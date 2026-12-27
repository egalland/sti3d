import Studio from "./Studio";
import {versionLabel} from "./release.js";
import { getChatGPTUser, chatGPTSignInPath, chatGPTSignOutPath } from "./chatgpt-auth";
import { accessStatus } from "./api/access.js";
import "./entrance.css";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// Original illustration based on the three layers of the workshop logo.
function Layers() {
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
      <path d="m60 210 120-60 120 60-120 60Z" fill="#17181b" opacity=".09" />
      {[96, 48, 0].map((dy) => (
        <g key={dy} transform={'translate(0 ' + dy + ')'} strokeLinejoin="round">
          <path d="m60 96 120-60 120 60-120 60Z" fill={dy ? "#fafbfc" : "#ff5828"} />
          <path d="m60 96 120 60v14L60 110Z" fill={dy ? "#bbc0c6" : "#da390b"} />
          <path d="m180 156 120-60v14l-120 60Z" fill={dy ? "#858b94" : "#ac2904"} />
          <path d="m60 96 120-60 120 60v14l-120 60-120-60V96l120 60 120-60m-120 60v14"
                stroke={dy ? "#666b72" : "#a32b08"} />
        </g>
      ))}
      <g stroke="white" strokeLinejoin="round" opacity=".72">
        <path d="m85 96 95-47.5L275 96l-95 47.5Z" />
        <path d="m109 96 71-35.5L251 96l-71 35.5Z" />
        <path d="m133 96 47-23.5L227 96l-47 23.5Z" />
        <path d="m157 96 23-11.5L203 96l-23 11.5Z" />
      </g>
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
            <img src="/favicon.svg" width="36" height="36" alt="" />
            Strate <b>3D</b><span className="dx-version" title="Version du site">{versionLabel}</span>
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
        <Layers />
      </div>
    </main>
  );
}
