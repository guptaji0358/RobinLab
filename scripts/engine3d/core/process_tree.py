"""Start a child process and be able to kill it with everything it started.

On Windows the child is put into a Job Object with "kill on close", so the tree
also dies if the host process disappears. A grandchild created in the instant
between process creation and job assignment would escape the job. On other
systems the child leads its own process group.
"""

import os
import signal
import subprocess

_WINDOWS = os.name == "nt"

if _WINDOWS:
    import ctypes
    from ctypes import wintypes

    _KILL_ON_JOB_CLOSE = 0x2000
    _EXTENDED_LIMIT_INFORMATION = 9

    class _BasicLimits(ctypes.Structure):
        _fields_ = [
            ("PerProcessUserTimeLimit", ctypes.c_int64),
            ("PerJobUserTimeLimit", ctypes.c_int64),
            ("LimitFlags", wintypes.DWORD),
            ("MinimumWorkingSetSize", ctypes.c_size_t),
            ("MaximumWorkingSetSize", ctypes.c_size_t),
            ("ActiveProcessLimit", wintypes.DWORD),
            ("Affinity", ctypes.c_size_t),
            ("PriorityClass", wintypes.DWORD),
            ("SchedulingClass", wintypes.DWORD),
        ]

    class _ExtendedLimits(ctypes.Structure):
        _fields_ = [
            ("BasicLimitInformation", _BasicLimits),
            ("IoInfo", ctypes.c_uint64 * 6),
            ("ProcessMemoryLimit", ctypes.c_size_t),
            ("JobMemoryLimit", ctypes.c_size_t),
            ("PeakProcessMemoryUsed", ctypes.c_size_t),
            ("PeakJobMemoryUsed", ctypes.c_size_t),
        ]

    def _kernel32():
        dll = ctypes.WinDLL("kernel32", use_last_error=True)
        dll.CreateJobObjectW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR]
        dll.CreateJobObjectW.restype = wintypes.HANDLE
        dll.SetInformationJobObject.argtypes = [
            wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD,
        ]
        dll.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
        dll.TerminateJobObject.argtypes = [wintypes.HANDLE, wintypes.UINT]
        dll.CloseHandle.argtypes = [wintypes.HANDLE]
        return dll


class ProcessTree:
    """A ``subprocess.Popen`` plus the means to end all of its descendants."""

    def __init__(self, command, **popen_arguments):
        self._job = None
        if _WINDOWS:
            popen_arguments.setdefault("creationflags", subprocess.CREATE_NO_WINDOW)
        else:
            popen_arguments.setdefault("start_new_session", True)
        self.process = subprocess.Popen(command, **popen_arguments)
        if _WINDOWS:
            self._job = self._create_job()

    def _create_job(self):
        dll = _kernel32()
        job = dll.CreateJobObjectW(None, None)
        if not job:
            return None
        limits = _ExtendedLimits()
        limits.BasicLimitInformation.LimitFlags = _KILL_ON_JOB_CLOSE
        configured = dll.SetInformationJobObject(
            job, _EXTENDED_LIMIT_INFORMATION, ctypes.byref(limits), ctypes.sizeof(limits)
        )
        if not configured or not dll.AssignProcessToJobObject(job, int(self.process._handle)):
            dll.CloseHandle(job)
            return None
        return job

    @property
    def has_job(self):
        return self._job is not None

    def kill(self, wait_s=10.0):
        """Kill the child and its descendants, then release OS handles.

        Safe to call more than once and after the child has already exited.
        Returns the child's exit code, or ``None`` if it could not be ended.
        """
        if _WINDOWS:
            if self._job is not None:
                dll = _kernel32()
                dll.TerminateJobObject(self._job, 1)
                dll.CloseHandle(self._job)
                self._job = None
            elif self.process.poll() is None:
                try:
                    subprocess.run(
                        ["taskkill", "/T", "/F", "/PID", str(self.process.pid)],
                        capture_output=True,
                        timeout=wait_s,
                        creationflags=subprocess.CREATE_NO_WINDOW,
                    )
                except (OSError, subprocess.TimeoutExpired):
                    pass  # process.kill() below is the last resort
        else:
            try:
                os.killpg(self.process.pid, signal.SIGKILL)
            except OSError:
                pass
        # Wait before any process.kill(): on Windows, kill() on a process that is
        # still being torn down records an exit code without waiting for it.
        try:
            return self.process.wait(timeout=wait_s)
        except subprocess.TimeoutExpired:
            self.process.kill()
        try:
            return self.process.wait(timeout=wait_s)
        except subprocess.TimeoutExpired:
            return None
