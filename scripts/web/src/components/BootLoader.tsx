/* Boot curtain markup. The logic lives in public/js/fx.js (legacy script, loaded by
   src/legacy.ts). fx.js reads this DOM, runs the log animation and removes the node.
   Hidden unless <html> has class "fx-booting" (set by the inline script in index.html). */
export default function BootLoader() {
  return (
    <div className="fx-loader" aria-hidden="true" data-nosnippet>
      <div className="fx-loader-panel top" />
      <div className="fx-loader-panel bot" />
      <div className="fx-boot">
        <pre className="fx-boot-log" />
        <div className="fx-boot-bar">
          <i />
        </div>
        <div className="fx-boot-pct">0%</div>
        <div className="fx-boot-skip">click or press any key to skip</div>
      </div>
    </div>
  );
}
