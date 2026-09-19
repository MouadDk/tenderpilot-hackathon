import React, { useState } from "react";
import ReactDOM from "react-dom/client";
import { AiConfigBanner } from "./AiConfigBanner.jsx";
import App from "./App.jsx";
import { UserApp } from "./user/UserApp.jsx";
import "./index.css";

const STORAGE_KEY = "tenderpilot:mode";

/** "?mode=dev" in the address wins; otherwise the last choice, otherwise the user view. */
function initialMode() {
  const fromUrl = new URLSearchParams(window.location.search).get("mode");
  if (fromUrl === "dev" || fromUrl === "user") return fromUrl;
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "dev" ? "dev" : "user";
  } catch {
    return "user";
  }
}

function Root() {
  const [mode, setMode] = useState(initialMode);

  function choose(next) {
    setMode(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // The choice is only a convenience: without storage, the default view is used.
    }
    const url = new URL(window.location.href);
    url.searchParams.set("mode", next);
    window.history.replaceState(null, "", url);
  }

  return (
    <>
      <div className="mode-switch" role="group" aria-label="Vue">
        <button type="button" className={mode === "user" ? "is-active" : ""} onClick={() => choose("user")}>
          Vue utilisateur
        </button>
        <button
          type="button"
          className={mode === "dev" ? "is-active" : ""}
          onClick={() => choose("dev")}
          title="Tout le détail technique : OCR, citations, modèles, runs de chaque agent"
        >
          Mode développeur
        </button>
      </div>
      <AiConfigBanner />
      {mode === "dev" ? <App /> : <UserApp />}
    </>
  );
}

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>
);
