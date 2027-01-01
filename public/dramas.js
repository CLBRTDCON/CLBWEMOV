const element = id => document.getElementById(id);
const mobile = location.pathname.startsWith('/mobile/');
if (mobile) element('home').href = '/mobile/index.html';
const normalize = text => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const link = path => 'https://idramio.com' + path;

async function start() {
  const response = await fetch('dramas.json');
  if (!response.ok) throw Error();
  const dramas = await response.json();
  const cards = dramas.map((drama, index) => {
    const card = document.createElement('button');
    const poster = new Image();
    poster.src = 'drama-' + index + '.jpg';
    poster.alt = '';
    poster.loading = 'lazy';
    card.append(poster, drama.title);
    card.onclick = () => location.hash = String(index);
    element('cards').append(card);
    return card;
  });
  function filter() {
    const query = normalize(element('query').value.trim());
    cards.forEach((card, index) => {
      card.hidden = !normalize(dramas[index].title).includes(query);
    });
    element('message').textContent = cards.every(card => card.hidden) ? 'Sin resultados.' : '';
  }
  function render() {
    const index = location.hash.slice(1);
    const drama = /^\d+$/.test(index) && dramas[index];
    element('browse').hidden = Boolean(drama);
    element('detail').hidden = !drama;
    if (!drama) return;
    element('cover').src = 'drama-' + index + '.jpg';
    element('title').textContent = drama.title;
    element('description').textContent = drama.description;
    element('full').href = link(drama.path);
    element('count').textContent = drama.episodes.length + ' capítulos en esta selección';
    element('episodes').replaceChildren(...drama.episodes.map(number => {
      const episode = document.createElement('a');
      episode.href = link(drama.path + '/' + number);
      episode.textContent = 'Cap. ' + number;
      return episode;
    }));
    window.scrollTo(0, 0);
  }
  element('query').oninput = filter;
  element('back').onclick = () => location.hash = '';
  window.addEventListener('hashchange', render);
  filter();
  render();
}
start().catch(() => element('message').textContent = 'No se pudo cargar el catálogo. Recarga la página.');
