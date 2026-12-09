// Copy of what tools/app/deploy.sh writes to access.config.js (that file stays on your computer, never in git).
// teamDomain: your Zero Trust team domain; aud: the Access application's "Application Audience (AUD) Tag";
// host: the one address the app answers on. Empty values keep the app closed (503).
export const ACCESS = { teamDomain: "", aud: "", host: "" };
