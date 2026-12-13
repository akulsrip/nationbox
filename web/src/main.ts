// Placeholder front end. The map and UI arrive in later milestones; the simulation
// itself lives in @nationbox/sim and never depends on anything in web/.
const app = document.querySelector<HTMLDivElement>('#app');
if (app) {
  app.textContent = 'NationBox: front end not built yet. See the CLI (pnpm sim).';
}
