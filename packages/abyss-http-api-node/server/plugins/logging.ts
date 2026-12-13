import { definePlugin } from "nitro";
import { requestLogging } from "../logging";

export default definePlugin(({ hooks }) => {
  const { onRequest, onResponse } = requestLogging();
  hooks.hook("request", onRequest);
  hooks.hook("response", onResponse);
});
