import { ModelViewer, fileUrl, modelFormats } from './viewer.js';

const $ = id => document.getElementById(id);
const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 3 });
const date = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
const kindText = { model: 'Модель', texture: 'Текстуры', archive: 'Архив', missing: 'Нет файла' };
const statusText = {
  original: 'Исходник', normalized: 'Приведена к GLB', optimized: 'Оптимизирована',
  failed: 'Загрузка не удалась', missing: 'Нет файла', pending: 'В очереди',
};
const distributionText = {
  'with-credit': 'Указать автора и лицензию',
  'noncommercial-with-credit': 'Некоммерческое использование с указанием автора',
  'share-alike-with-credit': 'Указать автора и сохранить условия лицензии',
  'unmodified-only': 'Распространение без изменений',
  'incorporated-without-separate-retrieval': 'В составе проекта, без доступа к отдельному файлу',
  cc0: 'Условия CC0', unknown: 'Требуется проверка',
};
const usageText = {
  map: 'Цвет', normalMap: 'Нормали', roughnessMap: 'Шероховатость', metalnessMap: 'Металличность',
  aoMap: 'Затенение', emissiveMap: 'Свечение', alphaMap: 'Прозрачность', bumpMap: 'Рельеф',
};
const imageFormats = new Set(['apng', 'avif', 'bmp', 'gif', 'jpg', 'jpeg', 'png', 'webp', 'tga', 'dds', 'exr', 'tif', 'tiff', 'ktx', 'ktx2']);
const state = {
  assets: [], counts: {}, asset: null, variant: null, variants: [], textures: [],
  modelInfo: null, mode: 'model', drafts: new Map(), requests: new Map(), pending: new Set(),
  modelSequence: 0, textureSequence: 0, commentSequence: 0,
};
const viewer = new ModelViewer($('model-stage'), info => {
  state.modelInfo = info;
  setStageControls(true);
  renderStats();
  renderTextures();
  renderClips();
});

function node(tag, value, className) {
  const element = document.createElement(tag);
  if (value != null) element.textContent = value;
  if (className) element.className = className;
  return element;
}

function option(value, label) {
  const item = node('option', label);
  item.value = value;
  return item;
}

function notice(message, error = false) {
  $('notice').textContent = message;
  $('notice').hidden = !message;
  $('notice').dataset.error = error;
}

async function api(path, data) {
  const response = await fetch(path, data === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

function fmt(value) {
  return Number.isFinite(value) ? number.format(value) : 'Нет данных';
}

function bytes(value) {
  if (!Number.isFinite(value)) return null;
  return value >= 1024 ** 2 ? `${fmt(value / 1024 ** 2)} МБ`
    : value >= 1024 ? `${fmt(value / 1024)} КБ` : `${fmt(value)} Б`;
}

function licenseLabel(source) {
  return source?.license && source.license.toLowerCase() !== 'unknown' ? source.license : 'Не установлена';
}

function searchKey(value) {
  return String(value ?? '').toLocaleLowerCase('ru').replaceAll('ё', 'е');
}

function formatOf(path = '') {
  return path.split('.').at(-1).toLowerCase();
}

function variantsFor(asset) {
  const variants = (asset.variants ?? []).map(variant => ({
    ...variant, format: (variant.format ?? formatOf(variant.path)).toLowerCase(),
  }));
  for (const file of asset.files ?? []) {
    const format = formatOf(file.path);
    if (file.role !== 'model' || !modelFormats.has(format) ||
        variants.some(variant => variant.path === file.path)) continue;
    variants.push({
      ...file.model, id: `original-${file.sha256?.slice(0, 12) ?? variants.length}`,
      format, kind: 'original', path: file.path, bytes: file.bytes, name: file.name,
    });
  }
  return variants;
}

function variantKind(variant) {
  return variant.kind || variant.id.split('-')[0];
}

function variantLabel(variant) {
  const kind = variantKind(variant);
  const type = { original: 'Исходник', normalized: 'Нормализована', optimized: 'Оптимизирована' };
  if (/lod/i.test(variant.id)) return variant.label || variant.id.toUpperCase();
  if (imageFormats.has(variant.format)) return `Текстура, ${variant.path?.split('/').at(-1)}`;
  if (kind === 'original' && variant.name) return `Исходник, ${variant.name}`;
  return [type[kind] || variant.label || kind, variant.format.toUpperCase()].join(', ');
}

function variantOptions(variants) {
  const labels = variants.map(variantLabel);
  return variants.map((variant, index) => {
    const label = labels[index];
    if (labels.indexOf(label) === labels.lastIndexOf(label)) return option(variant.id, label);
    const source = variant.sourceMember?.split('/').at(-1);
    const suffix = source ?? (variantKind(variant) === 'original'
      ? variant.path?.split('/').at(-1) : variant.id.split('-').at(-1));
    return option(variant.id, `${label}, ${suffix || variant.id}`);
  });
}

function variantRank(variant) {
  const kind = variantKind(variant);
  if (/lod-?0$/i.test(variant.id)) return 0;
  if (/lod-?\d+$/i.test(variant.id)) return 4;
  return ({ optimized: 1, normalized: 2, original: 3 })[kind] ?? 5;
}

function assetIndex(asset) {
  return searchKey([
    asset.id, asset.title, asset.description, asset.source?.author, asset.source?.license,
    ...(asset.tags ?? []), ...(asset.aliases ?? []), ...(asset.files ?? []).map(file => file.name),
  ].join(' '));
}

function filterOptions(id, raw, label, display = value => value) {
  const select = $(id);
  const previous = select.value;
  const values = [...new Set(raw.filter(Boolean))].sort((a, b) => display(a).localeCompare(display(b), 'ru'));
  select.replaceChildren(option('', label), ...values.map(value => option(value, display(value))));
  if (values.includes(previous)) select.value = previous;
}

function renderFilters() {
  filterOptions('kind', state.assets.map(asset => asset.kind), 'Все типы', value => kindText[value] ?? value);
  filterOptions('status', state.assets.map(asset => asset.status), 'Все стадии', value => statusText[value] ?? value);
  filterOptions('tag', state.assets.flatMap(asset => asset.tags ?? []), 'Все теги');
  filterOptions('license', state.assets.map(asset => licenseLabel(asset.source)), 'Все лицензии');
}

function renderResults(preferred = state.asset?.id) {
  const query = searchKey($('search').value).trim().split(/\s+/).filter(Boolean);
  const shown = state.assets.filter(asset => !($('kind').value && $('kind').value !== asset.kind)
    && !($('status').value && $('status').value !== asset.status)
    && !($('tag').value && !asset.tags?.includes($('tag').value))
    && !($('license').value && $('license').value !== licenseLabel(asset.source))
    && query.every(token => asset.index.includes(token)));
  const next = shown.find(asset => asset.id === preferred) ?? shown[0] ?? null;
  $('count').textContent = `Найдено ${number.format(shown.length)} из ${number.format(state.assets.length)}`;
  $('results').replaceChildren(...shown.map(asset => {
    const item = node('li');
    const button = node('button', null, 'result');
    button.type = 'button';
    button.dataset.id = asset.id;
    button.setAttribute('aria-current', String(asset.id === next?.id));
    const count = state.counts[asset.id] ?? 0;
    const labels = [kindText[asset.kind], statusText[asset.status], count ? `Комментарии: ${count}` : null];
    button.append(node('span', asset.title || asset.id, 'result-title'),
      node('span', labels.filter(Boolean).join(' / '), 'result-detail'));
    item.append(button);
    return item;
  }));
  if (next !== state.asset) selectAsset(next);
}

function setStageControls(enabled) {
  $('reset-camera').disabled = !enabled;
  $('wireframe').disabled = !enabled;
}

function useMode(mode) {
  state.mode = mode;
  const model = mode === 'model';
  $('mode-model').setAttribute('aria-pressed', String(model));
  $('mode-texture').setAttribute('aria-pressed', String(!model));
  $('model-stage').hidden = !model;
  $('texture-stage').hidden = model;
  $('view-controls').hidden = !model;
  viewer.setVisible(model);
  showStageMessage();
  if (!model) drawTexture();
  else {
    state.textureSequence += 1;
    state.textureAbort?.abort();
  }
}

function showStageMessage() {
  $('stage-message').textContent = state.mode === 'model' ? state.modelMessage ?? '' : '';
}

function selectAsset(asset) {
  const previousVariant = asset?.id === state.asset?.id ? state.variant?.id : null;
  if (asset?.id !== state.asset?.id) notice('');
  if (state.asset) state.drafts.set(state.asset.id, $('comment-body').value);
  state.asset = asset;
  $('asset').hidden = !asset;
  $('empty').hidden = Boolean(asset);
  for (const button of $('results').querySelectorAll('.result')) {
    button.setAttribute('aria-current', String(button.dataset.id === asset?.id));
  }
  if (!asset) {
    $('empty').firstElementChild.textContent = 'Материалы по этому запросу не найдены.';
    state.modelSequence += 1;
    state.textureSequence += 1;
    state.textureAbort?.abort();
    state.modelInfo = null;
    state.textures = [];
    viewer.load(null);
    return;
  }
  history.replaceState(null, '', `#${encodeURIComponent(asset.id)}`);
  $('asset-title').textContent = asset.title || asset.id;
  $('asset-kind').textContent = kindText[asset.kind] ?? 'Материал';
  $('asset-status').textContent = statusText[asset.status] ?? asset.status ?? 'Нет данных';
  $('description').textContent = asset.description || 'Описание пока не добавлено.';
  const confidence = { high: 'высокая', medium: 'средняя', low: 'низкая' };
  $('confidence').textContent = confidence[asset.confidence]
    ? `Уверенность в описании: ${confidence[asset.confidence]}` : '';
  $('asset-id').textContent = asset.id;
  $('tags').replaceChildren(...(asset.tags ?? []).map(tag => {
    const button = node('button', tag);
    button.type = 'button';
    button.dataset.tag = tag;
    return button;
  }));
  renderSource(asset.source ?? {});
  renderFiles(asset);
  state.variants = variantsFor(asset).sort((a, b) => variantRank(a) - variantRank(b));
  $('variant').replaceChildren(...variantOptions(state.variants));
  $('variant').hidden = state.variants.length === 0;
  const hasModel = state.variants.some(item => modelFormats.has(item.format));
  const hasImages = externalTextures(asset).length > 0;
  const preferred = state.variants.find(item => item.id === previousVariant) ?? state.variants[0] ?? null;
  if (preferred) $('variant').value = preferred.id;
  selectVariant(preferred);
  useMode((!hasModel && hasImages) || imageFormats.has(preferred?.format) ? 'texture' : 'model');
  $('comment-body').value = state.drafts.get(asset.id) ?? '';
  $('comment-status').textContent = '';
  $('comment-form').querySelector('button').disabled = state.pending.has(asset.id);
  loadComments(asset.id);
}

function addField(list, name, value) {
  if (value == null || value === '') return;
  const description = node('dd');
  if (value instanceof Node) description.append(value);
  else description.textContent = value;
  list.append(node('dt', name), description);
}

function sourceLink(url, label) {
  try {
    const target = new URL(url);
    if (!['https:', 'http:'].includes(target.protocol)) return null;
    const link = node('a', label || target.hostname);
    link.href = target.href;
    link.target = '_blank';
    link.rel = 'noreferrer noopener';
    return link;
  } catch {
    return null;
  }
}

function renderSource(source) {
  const list = $('source');
  list.replaceChildren();
  addField(list, 'Страница', sourceLink(source.url, 'Страница модели') ?? 'Нет ссылки');
  addField(list, 'Автор', sourceLink(source.authorUrl, source.author) ?? source.author ?? 'Не установлен');
  const license = licenseLabel(source);
  addField(list, 'Лицензия', sourceLink(source.licenseUrl, license) ?? license);
  addField(list, 'Проверка', source.verified ? 'Подтверждена источником' : 'Требуется проверка');
  addField(list, 'Условия', distributionText[source.distribution] ?? source.distribution);
  addField(list, 'Указание авторства', source.credit ?? source.credits);
  if (source.downloadUrl && source.downloadUrl !== source.url) {
    addField(list, 'Загрузка', sourceLink(source.downloadUrl, 'Ссылка из записи о загрузке'));
  }
  const evidence = [...new Set((source.evidence ?? []).map(item => ({
    'owner-screenshots': 'Снимки списка загрузок', 'glb-asset-extras': 'Атрибуция внутри GLB',
    'chrome-download': 'Запись Chrome', 'zone-identifier': 'Метка исходного файла',
  }[item.kind] ?? item.kind)).filter(Boolean))];
  if (evidence.length) addField(list, 'Подтверждения', evidence.join(', '));
}

function renderFiles(asset) {
  const list = $('files');
  list.replaceChildren();
  const seen = new Set();
  for (const file of asset.files ?? []) {
    const item = node('li', file.name || file.path);
    const size = bytes(file.bytes);
    if (size) item.append(node('small', size));
    if (file.sha256) {
      const details = node('details');
      details.append(node('summary', 'SHA-256'), node('small', file.sha256));
      item.append(details);
    }
    if (file.members?.length) {
      const details = node('details');
      details.append(node('summary', `Файлы в архиве\u00a0(${number.format(file.members.length)})`));
      for (const member of file.members) details.append(node('small', member.name));
      item.append(details);
    }
    if (file.inspectionError) item.append(node('small', file.inspectionError));
    seen.add(file.path);
    list.append(item);
  }
  for (const dependency of asset.dependencies ?? []) {
    if (seen.has(dependency.path)) continue;
    list.append(node('li', dependency.file || dependency.path));
  }
  $('notes').replaceChildren(...(asset.notes ?? []).map(note => node('li', note)));
}

function dimensions(value) {
  if (Array.isArray(value) && value.length === 3 && value.every(Number.isFinite)) return value;
  if (value?.min?.length === 3 && value?.max?.length === 3) {
    return value.max.map((axis, index) => axis - value.min[index]);
  }
  return null;
}

function renderStats() {
  const list = $('stats');
  list.replaceChildren();
  const variant = state.variant;
  if (!variant) {
    addField(list, 'Вариант', 'Нет данных');
    return;
  }
  const stats = { ...variant, ...variant.stats };
  const runtime = state.modelInfo;
  if (runtime?.versionChanged) {
    for (const key of ['triangles', 'vertices', 'textures', 'materials', 'animations', 'bounds', 'dimensions']) {
      delete stats[key];
    }
  }
  const extent = dimensions(stats.dimensions) ?? dimensions(stats.bounds) ?? runtime?.size;
  const units = ({ m: 'м', meter: 'м', meters: 'м', metres: 'м', cm: 'см', mm: 'мм' })[stats.units]
    ?? (variantKind(variant) !== 'original' && ['glb', 'gltf'].includes(variant.format) ? 'м' : null);
  addField(list, 'Формат', variant.format.toUpperCase());
  addField(list, 'Размер файла', bytes(runtime?.bytes ?? variant.bytes));
  if (imageFormats.has(variant.format)) {
    addField(list, 'Файл', variant.path);
    return;
  }
  addField(list, 'Треугольники', fmt(stats.triangles ?? runtime?.triangles));
  addField(list, 'Вершины', fmt(stats.vertices ?? runtime?.vertices));
  if (Number.isFinite(stats.materials ?? runtime?.materials)) {
    addField(list, 'Материалы', fmt(stats.materials ?? runtime.materials));
  }
  addField(list, 'Текстуры', fmt(Array.isArray(stats.textures) ? stats.textures.length :
    stats.textures ?? runtime?.textures.length));
  addField(list, 'Габариты X × Y × Z', extent?.every(Number.isFinite)
    ? extent.map(value => number.format(value)).join(' × ') + (units ? ` ${units}` : ' ед. модели') : 'Нет данных');
  if (stats.animations != null || runtime?.animations.length) {
    addField(list, 'Анимации', fmt(Array.isArray(stats.animations) ? stats.animations.length :
      stats.animations ?? runtime.animations.length));
  }
  addField(list, 'Файл в архиве', variant.sourceMember);
  addField(list, 'Файл', variant.path);
}

function externalTextures(asset, variant = null) {
  const items = new Map();
  const add = (path, name) => {
    if (fileUrl(path) && imageFormats.has(formatOf(path))) {
      items.set(path, { path, name: name || path.split('/').at(-1) });
    }
  };
  for (const file of asset.files ?? []) add(file.path, file.name);
  for (const item of asset.dependencies ?? []) add(item.path, item.file);
  for (const texture of asset.variants ?? []) add(texture.path);
  for (const resource of [...(variant?.resources ?? []), ...(Array.isArray(variant?.textures) ? variant.textures : [])]) {
    add(typeof resource === 'string' ? resource : resource.path, resource.name);
  }
  return [...items.values()];
}

function renderTextures() {
  const select = $('texture-choice');
  const previous = select.value;
  state.textures = [...(state.modelInfo?.textures ?? []), ...externalTextures(state.asset, state.variant)];
  select.replaceChildren(...state.textures.map((item, index) => option(String(index),
    usageText[item.usage] ? `${item.name} / ${usageText[item.usage]}` : item.name)));
  const selectedTexture = state.textures.findIndex(item => item.path && item.path === state.variant?.path);
  if (selectedTexture >= 0) select.value = String(selectedTexture);
  else if (Number(previous) < state.textures.length) select.value = previous || '0';
  $('mode-texture').disabled = !state.textures.length;
  const documented = state.variant?.embeddedTextures ?? [];
  const textureList = $('texture-list');
  textureList.replaceChildren(...documented.map(name => node('li', name)));
  const describe = size => [`${size.width} × ${size.height} px`, bytes(size.bytes)].filter(Boolean).join(', ');
  for (const item of state.variant?.textureMetrics ?? []) {
    if (!item.original?.width || !item.result?.width) continue;
    const summary = node('li', item.name || 'Текстура');
    summary.append(node('small', `Исходник ${describe(item.original)}`),
      node('small', `Результат ${describe(item.result)}`));
    textureList.append(summary);
  }
  for (const item of state.textures) {
    if (!item.path && documented.includes(item.name)) continue;
    const size = imageSize(item.texture?.image);
    textureList.append(node('li', size ? `${item.name} / ${size[0]} × ${size[1]} px` : item.name));
  }
  if (state.mode === 'texture') drawTexture();
}

function imageSize(image) {
  return image?.width > 0 && image?.height > 0 ? [image.width, image.height] : null;
}

async function decodedImage(response, format) {
  if (format === 'tif' || format === 'tiff') {
    const { TIFFLoader } = await import('three/addons/loaders/TIFFLoader.js');
    return new TIFFLoader().parse(await response.arrayBuffer());
  }
  if (format === 'tga') {
    const { TGALoader } = await import('three/addons/loaders/TGALoader.js');
    return new TGALoader().parse(await response.arrayBuffer());
  }
  return createImageBitmap(await response.blob());
}

async function drawTexture() {
  const sequence = ++state.textureSequence;
  state.textureAbort?.abort();
  const signal = (state.textureAbort = new AbortController()).signal;
  const texture = state.textures[Number($('texture-choice').value)];
  const canvas = $('texture-canvas');
  const info = $('texture-info');
  canvas.hidden = true;
  $('texture-choice').hidden = !state.textures.length;
  if (!texture) {
    info.textContent = 'Текстуры для просмотра отсутствуют.';
    return;
  }
  info.textContent = 'Загрузка текстуры…';
  let bitmap;
  try {
    let image = texture.texture?.image;
    if (texture.path) {
      const response = await fetch(fileUrl(texture.path), { signal });
      if (!response.ok) throw new Error('Image is unavailable');
      bitmap = await decodedImage(response, formatOf(texture.path));
      image = bitmap;
    }
    if (sequence !== state.textureSequence) return;
    const [width, height] = imageSize(image) ?? [];
    if (!width) throw new Error('Unsupported image data');
    const longest = Math.max(width, height);
    const ratio = Math.min(1024, Math.max(192, longest)) / longest;
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    if (image.data instanceof Uint8Array && image.data.byteLength === width * height * 4) {
      const pixels = new Uint8ClampedArray(image.data.buffer, image.data.byteOffset, image.data.byteLength);
      bitmap = await createImageBitmap(new ImageData(pixels, width, height), {
        resizeWidth: canvas.width, resizeHeight: canvas.height, resizeQuality: ratio > 1 ? 'pixelated' : 'high',
      });
      if (sequence !== state.textureSequence) return;
      image = bitmap;
    }
    const context = canvas.getContext('2d');
    context.imageSmoothingEnabled = ratio <= 1;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    canvas.hidden = false;
    info.textContent = `${width} × ${height} px`;
  } catch {
    if (sequence === state.textureSequence) info.textContent = 'Этот формат текстуры недоступен для просмотра.';
  } finally {
    bitmap?.close?.();
  }
}

function renderClips() {
  const clips = state.modelInfo?.animations ?? [];
  $('animation').replaceChildren(option('-1', 'Анимация остановлена'),
    ...clips.map((clip, index) => option(String(index), clip || `Анимация ${index + 1}`)));
  $('animation').hidden = !clips.length;
}

function selectVariant(variant) {
  const sequence = ++state.modelSequence;
  const wasImage = imageFormats.has(state.variant?.format);
  state.variant = variant;
  state.modelInfo = null;
  $('stage').dataset.modelState = 'idle';
  setStageControls(false);
  const supported = variant && modelFormats.has(variant.format) && fileUrl(variant.path);
  $('mode-model').disabled = !supported;
  state.modelMessage = supported ? 'Загрузка модели…' : variant ? 'Для этого формата нет 3D-просмотра.'
    : 'Для этой записи пока нет модели для просмотра.';
  showStageMessage();
  renderStats();
  renderTextures();
  renderClips();
  if (imageFormats.has(variant?.format)) useMode('texture');
  else if (supported && wasImage) useMode('model');
  viewer.load(supported ? variant : null).then(() => {
    if (sequence !== state.modelSequence || !supported) return;
    const messages = [];
    if (state.modelInfo?.resourceErrors) messages.push('Часть ресурсов модели недоступна.');
    if (state.modelInfo?.versionChanged) messages.push('Файл обновился. Обновите каталог, чтобы получить новые сведения.');
    state.modelMessage = messages.join(' ');
    $('stage').dataset.modelState = 'ready';
    showStageMessage();
  }).catch(error => {
    if (sequence !== state.modelSequence) return;
    state.modelMessage = 'Модель не открылась. Проверьте формат и связанные файлы.';
    $('stage').dataset.modelState = 'error';
    showStageMessage();
    console.warn('Model preview:', error.message);
  });
}

async function loadComments(assetId) {
  const sequence = ++state.commentSequence;
  $('comment-list').replaceChildren();
  try {
    const comments = await api(`/api/comments/${encodeURIComponent(assetId)}`);
    if (sequence !== state.commentSequence || state.asset?.id !== assetId) return;
    $('comment-list').replaceChildren(...comments.map(comment => {
      const item = node('li');
      const time = node('time', date.format(new Date(comment.createdAt)));
      time.dateTime = comment.createdAt;
      item.append(time, node('p', comment.body));
      return item;
    }));
  } catch {
    if (state.asset?.id === assetId) $('comment-status').textContent = 'Не удалось прочитать комментарии.';
  }
}

async function saveComment(event) {
  event.preventDefault();
  const id = state.asset?.id;
  const body = $('comment-body').value.trim();
  if (!id || !body || state.pending.has(id)) return;
  const prior = state.requests.get(id);
  const request = prior?.body === body ? prior : { id: crypto.randomUUID(), assetId: id, body };
  state.requests.set(id, request);
  state.pending.add(id);
  const button = event.currentTarget.querySelector('button');
  button.disabled = true;
  $('comment-status').textContent = 'Сохранение…';
  try {
    await api('/api/comments', request);
  } catch {
    if (state.asset?.id === id) $('comment-status').textContent = 'Не удалось сохранить комментарий. Повторите попытку.';
    return;
  } finally {
    state.pending.delete(id);
    if (state.asset?.id === id) button.disabled = false;
  }
  state.requests.delete(id);
  if (state.drafts.get(id)?.trim() === body) state.drafts.delete(id);
  if (state.asset?.id === id) {
    if ($('comment-body').value.trim() === body) $('comment-body').value = '';
    $('comment-status').textContent = 'Комментарий сохранён.';
    loadComments(id);
  }
  try {
    state.counts = await api('/api/comments');
    renderResults();
  } catch {
    // The comment is committed. The badge can be refreshed with the catalogue.
  }
}

async function importComments(event) {
  const file = event.currentTarget.files[0];
  event.currentTarget.value = '';
  if (!file) return;
  try {
    const result = await api('/api/comments/import', JSON.parse(await file.text()));
    state.counts = await api('/api/comments');
    if (state.asset) await loadComments(state.asset.id);
    renderResults();
    notice(`Добавлено комментариев: ${result.inserted}. Уже в каталоге: ${result.existing}.`);
  } catch (error) {
    notice(error.message === 'HTTP 409' ? 'В файле есть комментарий с тем же ID и другим текстом.'
      : 'Импорт не удался. Выберите JSON-файл, скачанный из каталога.', true);
  }
}

async function loadCatalogue() {
  $('reload').disabled = true;
  try {
    const [catalogue, counts] = await Promise.all([api('/api/catalogue'), api('/api/comments')]);
    const preferred = state.asset?.id ?? window.location.hash.slice(1);
    state.assets = catalogue.assets.map(asset => ({ ...asset, index: assetIndex(asset) }))
      .sort((a, b) => (a.title || a.id).localeCompare(b.title || b.id, 'ru'));
    state.counts = counts;
    renderFilters();
    renderResults(preferred);
    notice('');
  } catch {
    $('count').textContent = 'Каталог недоступен.';
    if (!state.asset) $('empty').firstElementChild.textContent = 'Файл catalogue.json недоступен. Проверьте путь к библиотеке в окне запуска.';
    notice('Не удалось открыть файл каталога.', true);
  } finally {
    $('reload').disabled = false;
  }
}

$('reload').addEventListener('click', loadCatalogue);
$('import').addEventListener('change', importComments);
$('search').addEventListener('input', () => renderResults());
for (const id of ['kind', 'status', 'tag', 'license']) $(id).addEventListener('change', () => renderResults());
$('results').addEventListener('click', event => {
  const id = event.target.closest('button')?.dataset.id;
  const selected = state.assets.find(asset => asset.id === id);
  if (selected && selected !== state.asset) selectAsset(selected);
});
$('tags').addEventListener('click', event => {
  if (!event.target.dataset.tag) return;
  $('tag').value = event.target.dataset.tag;
  renderResults();
});
$('variant').addEventListener('change', () => {
  selectVariant(state.variants.find(item => item.id === $('variant').value) ?? null);
});
$('mode-model').addEventListener('click', () => useMode('model'));
$('mode-texture').addEventListener('click', () => useMode('texture'));
$('texture-choice').addEventListener('change', drawTexture);
$('reset-camera').addEventListener('click', () => viewer.fitCamera());
$('wireframe').addEventListener('click', () => {
  viewer.setWireframe(!viewer.wireframe);
  $('wireframe').setAttribute('aria-pressed', String(viewer.wireframe));
});
$('animation').addEventListener('change', () => viewer.playClip(Number($('animation').value)));
$('comment-form').addEventListener('submit', saveComment);
window.addEventListener('pagehide', event => { if (!event.persisted) viewer.destroy(); });
loadCatalogue();
