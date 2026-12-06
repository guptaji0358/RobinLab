import { proxyProjectsApi } from "../_projects_proxy.js";

export function onRequest(context) {
  return proxyProjectsApi(context);
}
