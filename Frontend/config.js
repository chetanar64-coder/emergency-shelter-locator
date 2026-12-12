/* =========================================================
   Centralized Frontend API Configuration
   Automatically selects local FastAPI backend vs. Render production API
   ========================================================= */
(function (global) {
  "use strict";

  var host = global.location ? global.location.hostname : "";
  var port = global.location ? global.location.port : "";
  var protocol = global.location ? global.location.protocol : "";

  var isLocal =
    host === "localhost" ||
    host === "127.0.0.1" ||
    protocol === "file:";

  if (isLocal) {
    // Support running directly from FastAPI on :8001/app/ as well as Live Server -> :8000
    global.API_BASE_URL = port === "8001" ? "http://127.0.0.1:8001" : "http://127.0.0.1:8000";
  } else {
    global.API_BASE_URL = "https://emergency-shelter-locator.onrender.com";
  }
})(window);
