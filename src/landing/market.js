(function () {
  // 生成时间：服务器按 UTC+8 先写好一份，这里换成访问者本机时区。
  var stamp = document.querySelector('time[data-iso]');
  if (stamp) {
    var when = new Date(stamp.getAttribute('data-iso'));
    if (!isNaN(when.getTime())) {
      var fmt = new Intl.DateTimeFormat('en-CA', {
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit',
        hourCycle: 'h23', timeZoneName: 'shortOffset'
      });
      var bits = {};
      fmt.formatToParts(when).forEach(function (part) { bits[part.type] = part.value; });
      stamp.textContent = bits.year + '-' + bits.month + '-' + bits.day + ' ' +
        bits.hour + ':' + bits.minute + ':' + bits.second + ' (' + (bits.timeZoneName || '') + ')';
    }
  }

  var grid = document.getElementById('grid');
  if (!grid) return;

  var plugins = document.getElementById('plugins');
  var personas = document.getElementById('personas');
  var scripts = document.getElementById('scripts');
  var links = document.querySelectorAll('#market-nav a');
  var cards = personas.querySelectorAll('[data-persona]');
  var detail = document.getElementById('persona-detail');
  var activePreview;
  async function readCard(link, signal) {
    var response = await fetch(link.href, { signal: signal, credentials: 'omit', redirect: 'error' });
    if (!response.ok) throw Error('HTTP ' + response.status);
    var bytes = await response.arrayBuffer();
    if (bytes.byteLength !== Number(link.dataset.size)) throw Error('文件大小与索引不符');
    var hash = await crypto.subtle.digest('SHA-256', bytes);
    var hex = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
    if (hex !== link.dataset.digest) throw Error('文件内容与索引不符');
    return bytes;
  }
  function selectMarket() {
    if (activePreview) activePreview.abort();
    var detailId = location.hash.split('/')[1];
    var showPersonas = location.hash === '#personas' || location.hash.startsWith('#personas/');
    var showScripts = location.hash === '#scripts' || location.hash.startsWith('#scripts/');
    var card = showPersonas && Array.from(cards).find(function (item) { return item.dataset.id === detailId; });
    document.getElementById('persona-list').hidden = !!card;
    detail.hidden = !card;
    if (card) {
      detail.querySelector('h2').textContent = card.querySelector('h3').textContent;
      detail.querySelector('code').textContent = card.dataset.id + '.md';
      var file = card.querySelector('[download]');
      var action = detail.querySelector('[data-file]');
      action.href = file.href;
      action.download = file.download;
      action.dataset.size = file.dataset.size;
      action.dataset.digest = file.dataset.digest;
      var output = detail.querySelector('pre');
      var controller = activePreview = new AbortController();
      output.textContent = '正在读取作者原文…';
      readCard(file, controller.signal).then(bytes => {
        if (!controller.signal.aborted) output.textContent = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      }).catch(error => {
        if (!controller.signal.aborted) output.textContent = '原文读取失败：' + error.message;
      });
    }
    document.body.classList.toggle('persona-view', showPersonas || showScripts);
    plugins.hidden = showPersonas || showScripts;
    personas.hidden = !showPersonas;
    if (scripts) scripts.hidden = !showScripts;
    if (card) detail.scrollIntoView({ block: 'start' });
    links.forEach(function (link) {
      var activeHash = showPersonas ? '#personas' : showScripts ? '#scripts' : '#plugins';
      if (link.hash === activeHash) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
  }
  selectMarket();
  window.addEventListener('hashchange', selectMarket);
  var personaSearch = document.getElementById('persona-search');
  var tagSelect = document.getElementById('persona-tag');
  cards.forEach(function (card) {
    card.querySelector('[data-preview]').hidden = false;

  });
  personas.addEventListener('click', async function (event) {
    var link = event.target.closest('a[download], a[data-file]');
    if (!link || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    try {
      var bytes = await readCard(link, AbortSignal.timeout(20000));
      var blob = URL.createObjectURL(new Blob([bytes], { type: 'text/markdown;charset=utf-8' }));
      var save = document.createElement('a');
      save.href = blob;
      save.download = link.download;
      save.click();
      setTimeout(() => URL.revokeObjectURL(blob), 1000);
    } catch (error) { window.alert('下载失败：' + error.message); }
  });
  personaSearch.hidden = !cards.length;
  tagSelect.hidden = tagSelect.options.length < 2;
  function filterPersonas() {
    var term = personaSearch.value.trim().toLowerCase();
    var matches = 0;
    cards.forEach(function (card) {
      var tags = Array.from(card.querySelectorAll('.ps-tag'), function (tag) { return tag.textContent; });
      card.hidden = !card.dataset.persona.toLowerCase().includes(term) || (tagSelect.value && tags.indexOf(tagSelect.value) < 0);
      if (!card.hidden) matches++;
    });
    document.getElementById('persona-no-match').hidden = matches > 0;
  }
  personaSearch.addEventListener('input', filterPersonas);
  tagSelect.addEventListener('change', filterPersonas);

  var PAGE_SIZE = Number(grid.dataset.pageSize);
  var items = Array.prototype.map.call(grid.children, function (card) {
    return {
      el: card,
      text: card.getAttribute('data-search') || '',
      owner: card.getAttribute('data-owner') || ''
    };
  });
  var visible = items;
  var pagers = [document.getElementById('pager-top'), document.getElementById('pager-bottom')];
  var counter = document.getElementById('page-count');
  var nomatch = document.getElementById('no-match');
  var search = document.getElementById('search');
  var searchBox = document.getElementById('search-box');
  var chipBar = document.getElementById('chips');
  var terms = [];
  var searching = false;
  var page = 1;

  if (window.self !== window.top || /(^|[?&])embed(=|&|$)/.test(location.search)) {
    document.body.classList.add('embed');
  }

  function pageCount() { return Math.max(1, Math.ceil(visible.length / PAGE_SIZE)); }

  // 一个词条：@owner 只比作者，其余在 text 里找子串（text 已小写）。
  function makeTerm(raw) {
    var lower = raw.toLowerCase();
    if (raw.charAt(0) === '@') return { raw: raw, owner: lower.slice(1), text: '' };
    return { raw: raw, owner: null, text: lower };
  }

  // 已确认的标签 + 输入框里还没确认的草稿，一起当条件。
  function liveTerms() {
    var list = terms.slice();
    var draft = search ? search.value.trim() : '';
    if (draft) list.push(makeTerm(draft));
    return list;
  }

  function matches(item, list) {
    for (var i = 0; i < list.length; i++) {
      var term = list[i];
      if (term.owner !== null) {
        if (!term.owner) continue;
        if (item.owner.indexOf(term.owner) !== 0) return false;
      } else if (item.text.indexOf(term.text) < 0) {
        return false;
      }
    }
    return true;
  }

  function hasTerm(raw) {
    var lower = raw.toLowerCase();
    return terms.some(function (term) { return term.raw.toLowerCase() === lower; });
  }

  function renderChips() {
    if (!chipBar) return;
    chipBar.textContent = '';
    terms.forEach(function (term, index) {
      var chip = document.createElement('span');
      chip.className = 'chip';
      var text = document.createElement('span');
      text.textContent = term.raw;
      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'chip-x';
      remove.setAttribute('aria-label', '移除 ' + term.raw);
      remove.textContent = '×';
      remove.addEventListener('click', function () {
        terms.splice(index, 1);
        renderChips();
        run();
      });
      chip.appendChild(text);
      chip.appendChild(remove);
      chipBar.appendChild(chip);
    });
  }

  function run() {
    var list = liveTerms();
    searching = list.length > 0;
    visible = items.filter(function (item) { return matches(item, list); });
    page = 1;
    apply();
  }

  function label(cur, count) {
    var out = [];
    if (count <= 7) {
      for (var i = 1; i <= count; i++) out.push(i);
      return out;
    }
    out.push(1);
    var from = Math.max(2, cur - 1);
    var to = Math.min(count - 1, cur + 1);
    if (from > 2) out.push(null);
    for (var j = from; j <= to; j++) out.push(j);
    if (to < count - 1) out.push(null);
    out.push(count);
    return out;
  }

  function button(text, cls, disabled, onClick) {
    var el = document.createElement('button');
    el.type = 'button';
    el.textContent = text;
    if (cls) el.className = cls;
    if (disabled) el.disabled = true;
    else el.addEventListener('click', onClick);
    return el;
  }

  function paint(pager) {
    if (!pager) return;
    pager.textContent = '';
    var count = pageCount();
    pager.appendChild(button('上一页', null, page <= 1, function () { go(page - 1); }));
    label(page, count).forEach(function (item) {
      if (item === null) {
        var gap = document.createElement('span');
        gap.className = 'gap';
        gap.textContent = '…';
        pager.appendChild(gap);
        return;
      }
      var el = button(String(item), item === page ? 'is-active' : null, false, function () { go(item); });
      if (item === page) el.setAttribute('aria-current', 'page');
      pager.appendChild(el);
    });
    pager.appendChild(button('下一页', null, page >= count, function () { go(page + 1); }));
  }

  function apply() {
    var i;
    for (i = 0; i < items.length; i++) items[i].el.setAttribute('hidden', '');
    var from = (page - 1) * PAGE_SIZE;
    var to = Math.min(from + PAGE_SIZE, visible.length);
    for (i = from; i < to; i++) visible[i].el.removeAttribute('hidden');

    pagers.forEach(paint);
    if (counter) {
      var head = searching ? '找到 ' + visible.length + ' 个 · ' : '';
      counter.innerHTML = head + '第 <b>' + page + '</b> / ' + pageCount() + ' 页';
    }
    if (nomatch) {
      if (searching && !visible.length) {
        var shown = liveTerms().map(function (term) { return term.raw; }).join(' ');
        nomatch.textContent = '没有匹配「' + shown + '」的插件。';
        nomatch.removeAttribute('hidden');
      } else {
        nomatch.setAttribute('hidden', '');
      }
    }
  }

  // 滚到网格顶部，扣掉吸顶工具栏的高度，别让第一行藏在工具栏底下。
  function scrollToGrid() {
    var bar = document.querySelector('.toolbar');
    var offset = (bar ? bar.offsetHeight : 0) + 10;
    var top = grid.getBoundingClientRect().top + window.pageYOffset - offset;
    window.scrollTo({ top: top, behavior: 'smooth' });
  }

  function go(target) {
    page = Math.min(Math.max(1, target), pageCount());
    apply();
    scrollToGrid();
  }

  if (search) {
    var typing;
    // 边打边看结果：草稿也当条件，但只有回车/失焦才固化成 chip。
    var preview = function () {
      clearTimeout(typing);
      typing = setTimeout(run, 80);
    };

    var commit = function () {
      var draft = search.value.trim();
      if (!draft) return;
      if (!hasTerm(draft)) terms.push(makeTerm(draft));
      search.value = '';
      renderChips();
      run();
    };

    search.addEventListener('input', preview);
    search.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') {
        event.preventDefault();
        commit();
        return;
      }
      if (event.key === 'Backspace' && !search.value && terms.length) {
        terms.pop();
        renderChips();
        run();
        return;
      }
      if (event.key !== 'Escape') return;
      if (search.value) {
        search.value = '';
        run();
      } else if (terms.length) {
        terms = [];
        renderChips();
        run();
      }
    });
    // 点到搜索框外面就算确认；点到 chip 的 × 不算（那是在框内操作）。
    search.addEventListener('blur', function (event) {
      if (searchBox && event.relatedTarget && searchBox.contains(event.relatedTarget)) return;
      commit();
    });
    if (searchBox) {
      searchBox.addEventListener('click', function (event) {
        if (event.target === searchBox || event.target === chipBar) search.focus();
      });
    }
    document.addEventListener('keydown', function (event) {
      if (event.key === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        search.focus();
        search.select();
      }
    });
  }

  // 点卡片里的作者名 → 加一个 @owner 标签，只看这个作者。
  grid.addEventListener('click', function (event) {
    var trigger = event.target.closest ? event.target.closest('.owner') : null;
    if (!trigger) return;
    event.preventDefault();
    var owner = trigger.getAttribute('data-owner');
    if (!owner) return;
    var raw = '@' + owner;
    if (!hasTerm(raw)) {
      terms.push(makeTerm(raw));
      renderChips();
    }
    run();
    scrollToGrid();
  });

  // 一次只开一个菜单；点空白处或按 Esc 收起。
  var menus = Array.prototype.slice.call(document.querySelectorAll('details.menu'));
  menus.forEach(function (menu) {
    menu.addEventListener('toggle', function () {
      if (!menu.open) return;
      menus.forEach(function (other) {
        if (other !== menu) other.open = false;
      });
    });
  });
  document.addEventListener('click', function (event) {
    menus.forEach(function (menu) {
      if (menu.open && !menu.contains(event.target)) menu.open = false;
    });
  });
  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    menus.forEach(function (menu) { menu.open = false; });
  });

  pagers.forEach(function (pager) {
    if (pager) pager.removeAttribute('hidden');
  });
  apply();

  // 右下角进度球：环按滚动百分比收放，到 92% 变成置顶按钮。
  var ball = document.getElementById('ball');
  var bar = document.getElementById('ball-bar');
  var pct = document.getElementById('ball-pct');
  if (ball && bar && pct) {
    var R = 23;
    var C = 2 * Math.PI * R;
    bar.style.strokeDasharray = C + ' ' + C;
    bar.style.strokeDashoffset = C;

    var pending = false;
    var sync = function () {
      pending = false;
      var max = document.documentElement.scrollHeight - window.innerHeight;
      var ratio = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      bar.style.strokeDashoffset = C * (1 - ratio);
      pct.textContent = Math.round(ratio * 100) + '%';
      // 页面短到不用滚（或是被搜索筛得只剩几张卡）就不显示，省得 0% 的球飘在那儿。
      ball.classList.toggle('is-on', max > 0 && ratio > 0.02);
      ball.classList.toggle('is-top', ratio >= 0.92);
    };

    window.addEventListener('scroll', function () {
      if (pending) return;
      pending = true;
      requestAnimationFrame(sync);
    }, { passive: true });
    window.addEventListener('resize', sync);
    ball.addEventListener('click', function () {
      if (!ball.classList.contains('is-top')) return;
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    sync();
  }
})();
