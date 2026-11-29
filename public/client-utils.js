(() => {
  const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function imageURL(value) {
    if (typeof value !== 'string') return '';
    if (/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) return value;
    if (/^\/?(?:assets|images)\/[a-zA-Z0-9_/-]+\.(?:png|jpe?g|webp)$/i.test(value)) return value;
    try { const url = new URL(value); return url.protocol === 'https:' ? url.href : ''; } catch { return ''; }
  }
  const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').trim();
  const species = value => ({cao:'Cão',gato:'Gato',outro:'Outro'}[normalize(value)] || 'Não informada');
  function dateLabel(value) {
    if (!value) return 'Data não informada';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? 'Data não informada' : date.toLocaleDateString('pt-BR');
  }
  async function api(url, options) {
    const response = await fetch(url, options);
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(data?.erro || 'Não foi possível concluir a operação.');
      error.status = response.status;
      throw error;
    }
    return data;
  }
  async function session() {
    // Nunca use dados de login salvos no localStorage como prova de identidade.
    try { localStorage.removeItem('usuarioLogado'); } catch {}
    try { return await api('/api/sessao'); }
    catch (err) { if (err.status === 401) return null; throw err; }
  }
  function toastContent(element, message, error) {
    element.textContent = (error ? '⚠️ ' : '✅ ') + String(message ?? '');
  }
  function fillRegions(select, pets) {
    const values = [...new Set(pets.map(p => String(p.regiao || '').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
    const previous = select.value;
    select.replaceChildren(new Option('Todas as regiões','todos'), ...values.map(v=>new Option(v,v)));
    if (values.includes(previous)) select.value = previous;
  }
  window.BPClient = Object.freeze({escapeHTML,imageURL,normalize,species,dateLabel,api,session,toastContent,fillRegions});
})();
