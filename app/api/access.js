// Access is scoped to an owner-only Site. No shared or anonymous deployment.
export function denied(request) {
  if (!import.meta.env.DEV && !request.headers.get("oai-authenticated-user-id"))
    return new Response("Connexion ChatGPT requise.",{status:401});
  if(request.method!=="GET" && (request.headers.get("x-strate")!=="1" ||
      ["cross-site","same-site"].includes(request.headers.get("sec-fetch-site"))))
    return new Response("Accès refusé.",{status:403});
}
export const headers = {"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
export const json = (obj,status=200) => Response.json(obj,{status,headers});
