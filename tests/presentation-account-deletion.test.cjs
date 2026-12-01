const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { webcrypto } = require("node:crypto");

const source = fs.readFileSync(path.join(__dirname, "..", "src/local-preview.js"), "utf8")
  .replaceAll("import.meta.env.MODE", '"presentation"')
  .replaceAll("import.meta.env.VITE_BUSCAPET_LOCAL_PREVIEW", '"true"')
  .replaceAll("import.meta.url", '"https://buscapet.test/src/local-preview.js"')
  .replace('import { possibleMatches } from "./pet-matching.js";', "const possibleMatches = globalThis.__match;");

function storage() {
  const values = new Map();
  return { getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); } };
}
async function boot(localStorage = storage()) {
  const { possibleMatches } = await import("../src/pet-matching.js");
  const window = { BPSupabase: { configured: false }, BPMatch: { possibleMatches } };
  const indexedDB = { deleteDatabase() {
    const request = {};
    queueMicrotask(() => request.onsuccess?.());
    return request;
  } };
  const sessionStorage = storage();
  vm.runInNewContext(source, {
    window, localStorage, sessionStorage, crypto: webcrypto, TextEncoder, URL, Blob,
    structuredClone, __match: possibleMatches, indexedDB,
  }, { filename: "src/local-preview.js" });
  return { auth: window.BPAuth, store: window.BPRemoteStore,
    preview: window.BPLocalPreview, localStorage };
}
const tutorLogin = async (app) => app.auth.signIn("tutor@buscapet.test", "BuscaPet@2026");
const adminLogin = async (app) => app.auth.signIn("admin@buscapet.test", "BuscaPet@2026");


const password = "Homologacao@123";
async function register(app, email) {
  return app.auth.signUp({ name: "Conta de teste", email, password, passwordConfirmation: password, acceptTerms: true, acceptPrivacy: true });
}
test("exclusão exige sessão, senha, confirmação e protege contas de demonstração", async () => {
  const app = await boot();
  await assert.rejects(app.auth.deleteOwnAccount(password, "EXCLUIR"), /Entre/);
  await tutorLogin(app);
  assert.equal(app.auth.canDeleteOwnAccount(), false);
  await assert.rejects(app.auth.deleteOwnAccount("BuscaPet@2026", "EXCLUIR"), /demonstração/);
  await adminLogin(app);
  await assert.rejects(app.auth.deleteOwnAccount("BuscaPet@2026", "EXCLUIR"), /demonstração/);
  await app.auth.signOut();
  await register(app, "apagar@example.test");
  await app.auth.signIn("apagar@example.test", password);
  assert.equal(app.auth.canDeleteOwnAccount(), true);
  await assert.rejects(app.auth.deleteOwnAccount("incorreta", "EXCLUIR"), /Senha incorreta/);
  await assert.rejects(app.auth.deleteOwnAccount(password, "CANCELAR"), /Digite EXCLUIR/);
  assert.ok(app.auth.getCurrentUser());
});
test("remove conta, pets, alertas, avistamentos, agenda e carteirinha sem afetar outras contas", async () => {
  const app = await boot();
  const a = await register(app, "a@example.test");
  const b = await register(app, "b@example.test");
  await app.auth.signIn("a@example.test", password);
  const pet = await app.store.createPet({ name: "Pet A", species: "dog" });
  await app.store.savePetCard(pet.id, { vaccines: "Teste" });
  await app.store.createCareEvent({ pet_id: pet.id, title: "Consulta", date: "2026-12-03", category: "vet", notes: "" });
  const own = await app.store.createOccurrence({ pet_id: pet.id, type: "lost", visibility: "public", city: "Campo Grande", region: "Centro", description: "Alerta de teste" });
  await app.auth.signIn("b@example.test", password);
  const other = await app.store.createPet({ name: "Pet B", species: "cat" });
  await app.store.createSighting({ occurrence_id: own.id, description: "Avistamento de teste" });
  await app.auth.signIn("a@example.test", password);
  const seed = "20000000-0000-4000-8000-000000000001";
  await app.store.createSighting({ occurrence_id: seed, description: "Pista de teste" });
  await app.store.reportOccurrence(seed, "other", "Relato privado de teste");
  const deleted = await app.auth.deleteOwnAccount(password, "EXCLUIR");
  assert.equal(deleted.deleted, true);
  assert.equal(deleted.photosRemoved, true);
  assert.equal(app.auth.getCurrentUser(), null);
  await assert.rejects(app.auth.signIn("a@example.test", password), /inválidos/);
  await app.auth.signIn("b@example.test", password);
  assert.equal((await app.store.listOwnPets())[0].id, other.id);
  assert.equal(await app.store.getOccurrence(own.id), null);
  await adminLogin(app);
  const snapshot = await app.store.localAdminSnapshot();
  assert.ok(!snapshot.users.some(u => u.id === a.id));
  assert.ok(snapshot.users.some(u => u.id === b.id));
  assert.ok(!snapshot.pets.some(p => p.id === pet.id));
  assert.ok(!snapshot.sightings.some(s => s.reporter_id === a.id || s.occurrence_id === own.id));
  assert.ok(snapshot.reports.some(r => r.occurrence_id === seed && r.reporter_id === null));
  const persisted = JSON.parse(app.localStorage.getItem("bp.modern-preview.v1"));
  assert.ok(!persisted.petCards.some(r => r.owner_id === a.id));
  assert.ok(!persisted.careEvents.some(r => r.owner_id === a.id));
  const reloaded = await boot(app.localStorage);
  await assert.rejects(reloaded.auth.signIn("a@example.test", password), /inválidos/);
  await reloaded.auth.signIn("b@example.test", password);
});
test("a conta excluída pode se cadastrar novamente sem recuperar registros antigos", async () => {
  const app = await boot();
  const old = await register(app, "novo@example.test");
  await app.auth.signIn("novo@example.test", password);
  await app.store.createPet({ name: "Antigo", species: "dog" });
  await app.auth.deleteOwnAccount(password, "EXCLUIR");
  const next = await register(app, "novo@example.test");
  assert.notEqual(old.id, next.id);
  await app.auth.signIn("novo@example.test", password);
  assert.equal((await app.store.listOwnPets()).length, 0);
});
