import {Fox, WorkshopLogo} from "./WorkshopLogo.jsx";
import Studio from "./Studio";
import {versionLabel} from "./release.js";
import { getChatGPTUser, chatGPTSignInPath, chatGPTSignOutPath } from "./chatgpt-auth";
import { accessStatus } from "./api/access.js";
import "./entrance.css";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Renard posé sur le plateau de fabrication.
function WorkshopPlate() {
  return (
    <svg className="entrance-art" viewBox="0 0 360 320" aria-hidden="true" fill="none">
      <defs>
        <pattern id="plate-grid" width="48" height="24" patternUnits="userSpaceOnUse">
          <path d="M0 12 24 0 48 12 24 24Z" stroke="#c3c6cb" />
        </pattern>
        <radialGradient id="plate-fade">
          <stop offset=".46" stopColor="white" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </radialGradient>
        <mask id="plate-mask">
          <rect y="110" width="360" height="210" fill="url(#plate-fade)" />
        </mask>
      </defs>
      <rect y="110" width="360" height="210" fill="url(#plate-grid)" mask="url(#plate-mask)" />
      <ellipse cx="180" cy="248" rx="93" ry="15" fill="#17181b" opacity=".09" />
      <g transform="translate(101 19) scale(.44)"><Fox /></g>
    </svg>
  );
}

export default async function Page() {
  const status = await accessStatus(await getChatGPTUser());
  if (status === 200) return <Studio />;
  const signedIn = status === 403;
  return (
    <main className="entrance">
      <div className="entrance-layout">
        <div className="entrance-copy">
          <div className="brand">
            <WorkshopLogo /><span className="dx-version" title="Version du site">{versionLabel}</span>
          </div>
          <h1>{signedIn ? "Accès réservé" : "Atelier privé"}</h1>
          <p>{signedIn
            ? "Ce compte ne donne pas accès à l’atelier. Utilise le compte ChatGPT du propriétaire."
            : "Connecte-toi avec le compte du propriétaire pour ouvrir la file d’impression, le journal et la collection."}
          </p>
          <a className="entrance-action" target="_top"
             href={signedIn ? chatGPTSignOutPath("/") : chatGPTSignInPath("/")}>
            {signedIn ? "Changer de compte" : "Se connecter avec ChatGPT"}
          </a>
        </div>
        <WorkshopPlate />
      </div>
    </main>
  );
}
