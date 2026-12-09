
    const API = 'https://api.webafliados.shop';
    let SESSION = null;
    let IS_ADMIN = false;
    let heroTimer = null;
    let heroIndex = 0;
    let heroSlides = [];

    // ── SUB-CONTAS ──
    let _subAccounts = [];         // lista completa carregada do backend
    let _activeSubAccount = null;  // objeto { id, name, shopee_app_id, ... }

    function _saveActiveSubAccount(sub) {
      _activeSubAccount = sub;
      try { sessionStorage.setItem('wa_active_sub', JSON.stringify(sub)); } catch(e) {}
      try { localStorage.setItem('wa_active_sub', JSON.stringify(sub)); } catch(e) {}
      _updateSubAccountChip();
    }

    function _loadActiveSubAccount() {
      try {
        const s = sessionStorage.getItem('wa_active_sub') || localStorage.getItem('wa_active_sub');
        if (s) _activeSubAccount = JSON.parse(s);
      } catch(e) {}
    }

    function _updateSubAccountChip() {
      const chip = document.getElementById('subAccountChip');
      const name = document.getElementById('subAccountChipName');
      if (!chip || !name) return;
      if (_activeSubAccount) {
        chip.style.display = 'flex';
        name.textContent = _activeSubAccount.name || '—';
      } else {
        chip.style.display = 'none';
      }
    }

    async function _ensureSubAccounts() {
      if (_subAccounts.length > 0) return;
      if (!SESSION) return;
      // Tenta ate 3 vezes antes de desistir (rede instavel, token momentaneo)
      for (let attempt = 1; attempt <= 3; attempt++) {
        try {
          const res = await fetch(API + '/api/subaccounts', {
            headers: { 'Authorization': 'Bearer ' + SESSION.token }
          });
          if (!res.ok) throw new Error('HTTP ' + res.status);
          const data = await res.json();
          _subAccounts = data.subAccounts || [];
          // define ativa: tenta recuperar da sessao, senao usa a primeira
          _loadActiveSubAccount();
          if (!_activeSubAccount && _subAccounts.length > 0) {
            _saveActiveSubAccount(_subAccounts[0]);
          } else if (_activeSubAccount) {
            const fresh = _subAccounts.find(s => s.id === _activeSubAccount.id);
            if (fresh) _saveActiveSubAccount(fresh);
            else if (_subAccounts.length > 0) _saveActiveSubAccount(_subAccounts[0]);
          }
          return; // sucesso, sai do loop
        } catch(e) {
          console.warn('sub-contas tentativa ' + attempt + ':', e);
          if (attempt < 3) await new Promise(r => setTimeout(r, 1500));
        }
      }
      console.error('sub-contas: falhou apos 3 tentativas');
    }

    function toggleSubAccountDropdown() {
      const dd = document.getElementById('subAccountDropdown');
      const ov = document.getElementById('subAccountDropdownOverlay');
      if (dd.classList.contains('open')) {
        closeSubAccountDropdown();
      } else {
        dd.classList.add('open');
        ov.style.display = 'block';
        // garante que sub-contas foram carregadas antes de renderizar
        _ensureSubAccounts().then(() => _renderSubAccountDropdown());
      }
    }

    function closeSubAccountDropdown() {
      document.getElementById('subAccountDropdown').classList.remove('open');
      document.getElementById('subAccountDropdownOverlay').style.display = 'none';
    }

    function _renderSubAccountDropdown() {
      const list = document.getElementById('subAccountDropdownList');
      if (!_subAccounts.length) {
        list.innerHTML = '<div style="padding:8px 12px;font-size: 13.5px;color:var(--text-faint);">Nenhuma sub-conta encontrada.</div>';
        return;
      }
      list.innerHTML = _subAccounts.map(sub => {
        const isActive = _activeSubAccount && _activeSubAccount.id === sub.id;
        const initial = (sub.name || '?')[0].toUpperCase();
        return `
          <div class="sub-account-dropdown-item ${isActive ? 'active' : ''}" onclick="selectSubAccount(${sub.id})">
            <div class="sub-account-dropdown-avatar ${isActive ? '' : 'inactive'}">${initial}</div>
            <div class="sub-account-dropdown-info">
              <div class="sub-account-dropdown-name">${escapeHtml(sub.name)}</div>
              <div class="sub-account-dropdown-status">${sub.shopee_app_id ? 'API configurada ' : 'API pendente'}</div>
            </div>
            ${isActive ? '<span class="sub-account-dropdown-check"></span>' : ''}
          </div>
        `;
      }).join('');
    }

    function selectSubAccount(subId) {
      const sub = _subAccounts.find(s => s.id === subId);
      if (sub) _saveActiveSubAccount(sub);
      closeSubAccountDropdown();
    }

    function openNewSubAccountModal() {
      document.getElementById('newSubAccountName').value = '';
      const st = document.getElementById('newSubAccountStatus');
      st.style.display = 'none';
      document.getElementById('newSubAccountModal').classList.add('open');
      setTimeout(() => document.getElementById('newSubAccountName').focus(), 200);
    }

    function closeNewSubAccountModal() {
      document.getElementById('newSubAccountModal').classList.remove('open');
    }

    async function createNewSubAccount() {
      const name = document.getElementById('newSubAccountName').value.trim();
      const btn = document.getElementById('newSubAccountBtn');
      const st = document.getElementById('newSubAccountStatus');
      if (!name) { showStatus(st, 'Digite um nome para a sub-conta.', 'err'); return; }
      btn.disabled = true;
      btn.textContent = 'Criando...';
      try {
        const res = await fetch(API + '/api/subaccounts', {
          method: 'POST',
          headers: {
            'Authorization': 'Bearer ' + SESSION.token,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ name })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao criar sub-conta');
        // força recarregar lista
        _subAccounts = [];
        await _ensureSubAccounts();
        // seleciona a nova automaticamente
        const nova = _subAccounts.find(s => s.name === name) || _subAccounts[_subAccounts.length - 1];
        if (nova) _saveActiveSubAccount(nova);
        closeNewSubAccountModal();
        // atualiza a lista na tela Conta se estiver aberta
        if (document.getElementById('accountSection').style.display !== 'none') {
          renderSubAccountList();
        }
      } catch(e) {
        showStatus(st, '' + e.message, 'err');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Criar sub-conta';
      }
    }

    async function renderSubAccountList() {
      const list = document.getElementById('subAccountList');
      if (!list) return;
      list.innerHTML = '<div class="loading" style="padding:20px 0;">Carregando...</div>';
      await _ensureSubAccounts();
      if (!_subAccounts.length) {
        list.innerHTML = '<div class="status info" style="display:block;">Nenhuma sub-conta encontrada.</div>';
        return;
      }
      list.innerHTML = _subAccounts.map(sub => {
        const isActive = _activeSubAccount && _activeSubAccount.id === sub.id;
        const initial = (sub.name || '?')[0].toUpperCase();
        const hasApi = !!sub.shopee_app_id;
        return `
          <div class="subaccount-item ${isActive ? 'active' : ''}" onclick="selectSubAccount(${sub.id}); renderSubAccountList();">
            <div class="subaccount-avatar ${isActive ? '' : 'inactive'}">${initial}</div>
            <div class="subaccount-info">
              <div class="subaccount-name">${escapeHtml(sub.name)}</div>
              <div class="subaccount-meta ${hasApi ? 'ok' : 'warn'}">${hasApi ? 'API configurada ' : 'API Shopee pendente'}</div>
            </div>
            ${isActive ? '<span class="subaccount-badge">ATIVA</span>' : '<span class="subaccount-arrow">›</span>'}
          </div>
        `;
      }).join('');
    }

    function urlB64ToUint8Array(base64String) {
      const padding = '='.repeat((4 - base64String.length % 4) % 4);
      const base64 = (base64String + padding).replace(/\-/g, '+').replace(/_/g, '/');
      const rawData = window.atob(base64);
      const outputArray = new Uint8Array(rawData.length);
      for (let i = 0; i < rawData.length; ++i) {
        outputArray[i] = rawData.charCodeAt(i);
      }
      return outputArray;
    }

    // ── Retomada: lembra a tela (link/print) e o link colado se o celular descartar o app ──
    function _saveLastScreen(name) {
      try { localStorage.setItem('wa_last_screen', JSON.stringify({ name: name, at: Date.now() })); } catch(e) {}
    }
    function _restoreLastScreen() {
      try {
        const raw = localStorage.getItem('wa_last_screen');
        if (!raw) return false;
        const st = JSON.parse(raw);
        // Expira em 2 horas, como a tela do prompt
        if (!st || !st.at || Date.now() - st.at > 2 * 60 * 60 * 1000) { localStorage.removeItem('wa_last_screen'); return false; }
        if (st.name === 'link')   { showLinkAnuncioScreen();   return true; }
        if (st.name === 'pincar') { showPincarAnuncioScreen(); return true; }
        if (st.name === 'vplink') { showVideoPlanScreen(); return true; }
      } catch(e) {}
      return false;
    }
    document.addEventListener('input', function(e) {
      if (e.target && e.target.id === 'linkAnuncioInput') {
        try { localStorage.setItem('wa_draft_link', e.target.value); } catch(err) {}
      }
    });

    function getSession() {
      const saved = localStorage.getItem('wa_session');
      if (!saved) return null;
      try { return JSON.parse(saved); } catch(e) { return null; }
    }

    function goHome() {
      if (SESSION) {
        showDash();
      } else {
        hideAllCards();
        document.getElementById('loginSection').style.display = 'block';
      }
    }

    function hideAllCards() {
      try { localStorage.removeItem('wa_last_screen'); } catch(e) {}
      ['videoModeSection','videoPlanSection','loginSection','registerSection','dashSection','accountSection','pushSection','promptSection','packageSection','uploadSection','settingsMenuSection','settingsSection','apiAfiliadoSection','onboardingSection','aiSettingsSection','pincarAnuncioSection','linkAnuncioSection','searchNowSection','aiEditSection','promptsListSection','promptDetailSection','anuncioExpressSection','videosPublicadosSection','videoCreatorSection','appsSection'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
      });
      document.getElementById('bottomNav').style.display = 'none';
      document.getElementById('headerActions').style.display = 'none';
    }

    function setActiveNav(id) {
      ['navInicio','navExplorar','navVideoIA','navProjetos','navVoce'].forEach(n => {
        const el = document.getElementById(n);
        if (el) el.classList.remove('active');
      });
      if (id) { const el = document.getElementById(id); if (el) el.classList.add('active'); }
    }

    window.addEventListener('load', async () => {
      if ('serviceWorker' in navigator) {
        try {
          await navigator.serviceWorker.register('./sw.js');
        } catch(e) {
          console.warn('SW erro:', e.message);
        }
      }

      SESSION = getSession();

      const params = new URLSearchParams(window.location.search);
      const view = params.get('view');
      const inviteCode = params.get('invite');

      // Se tem código de convite na URL, abre tela de cadastro
      if (inviteCode) {
        hideAllCards();
        document.getElementById('registerSection').style.display = 'block';
        setTimeout(() => {
          const el = document.getElementById('regCodeInput');
          if (el) el.value = inviteCode;
        }, 100);
        return;
      }

      if (view === 'prompt') {
        renderPromptView(params);
        return;
      }

      if (view === 'package') {
        renderPackageView(params);
        return;
      }

      if (view === 'upload') {
        if (SESSION) {
          showUploadScreen();
        } else {
          hideAllCards();
          document.getElementById('loginSection').style.display = 'block';
        }
        return;
      }

      if (SESSION) {
        // Antes de confiar no token salvo, valida ele com o servidor. Sem
        // isso, um token expirado (dias parado) fazia o app pular direto
        // pro dashboard achando que estava logado, e só quebrava depois,
        // com "Token inválido ou expirado" em telas espalhadas pelo app —
        // uma experiência confusa. Agora, se o token não for mais válido,
        // a sessão é limpa e a tela de login aparece normalmente.
        const tokenValido = await _validarSessao();
        if (!tokenValido) {
          SESSION = null;
          localStorage.removeItem('wa_session');
          document.body.classList.add('pre-login');
        } else {
          document.body.classList.remove('pre-login');
          await _ensureSubAccounts();
          // Tenta restaurar tela do prompt somente apos carregar sub-contas
          if (_subAccounts.length > 0 && restorePromptIfNeeded()) return;
          if (_subAccounts.length > 0 && _restoreLastScreen()) return;
          _goToDashOrOnboarding();
        }
      } else {
        document.body.classList.add('pre-login');
      }
    });

    // Faz uma checagem leve e rapida do token salvo contra o servidor.
    // Retorna true se o token ainda e valido, false caso contrario
    // (expirado, revogado, ou erro de rede tratado como invalido por
    // seguranca — evita deixar o usuario preso numa tela quebrada).
    async function _validarSessao() {
      // Só invalida a sessão quando o servidor diz que o token não vale (401/403/404).
      // Erro de rede, servidor acordando (502/503), 429 ou 500 NÃO podem deslogar:
      // ao voltar do segundo plano isso acontece com frequência e apagava o login.
      const ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      const timer = ctrl ? setTimeout(function() { ctrl.abort(); }, 12000) : null;
      try {
        const res = await fetch(API + '/api/affiliates/me', {
          headers: { 'Authorization': 'Bearer ' + SESSION.token },
          signal: ctrl ? ctrl.signal : undefined
        });
        if (res.status === 401 || res.status === 403 || res.status === 404) return false;
        return true;
      } catch (e) {
        return true;
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    function renderPromptView(params) {
      hideAllCards();
      document.getElementById('pageSubtitle').style.display = 'block';
      document.getElementById('pageSubtitle').textContent = 'Vídeo pronto para gerar';
      document.getElementById('promptSection').style.display = 'block';
      const text = params.get('text') || '(prompt vazio)';
      document.getElementById('promptText').textContent = decodeURIComponent(text);
      window._currentPrompt = decodeURIComponent(text);

      const imageParam = params.get('image');
      const imageUrl = imageParam ? decodeURIComponent(imageParam) : '';
      window._currentProductImage = imageUrl;
      const imgEl = document.getElementById('promptProductImage');
      if (imageUrl) {
        imgEl.src = imageUrl;
        imgEl.style.display = 'block';
      } else {
        imgEl.style.display = 'none';
      }

      // Lê packageId da URL e mostra seção de envio de vídeo
      const packageId = params.get('packageId');
      window._currentPackageId = packageId || null;
      const uploadSection = document.getElementById('promptUploadSection');
      if (uploadSection) uploadSection.style.display = packageId ? 'block' : 'none';

      // Ler narration da URL e mostrar secao
      const narrationParam = params.get('narration');
      const narrationText = narrationParam ? decodeURIComponent(narrationParam) : '';
      window._currentNarration = narrationText;
      const narrationSection = document.getElementById('promptNarrationSection');
      const narrationEl = document.getElementById('promptNarrationText');
      if (narrationSection && narrationEl && narrationText) {
        narrationEl.textContent = narrationText;
        narrationSection.style.display = 'block';
      } else if (narrationSection) {
        narrationSection.style.display = 'none';
      }

      // Salva estado no localStorage para restaurar mesmo apos login
      try {
        localStorage.setItem('wa_prompt_state', JSON.stringify({
          text: window._currentPrompt,
          image: imageUrl,
          packageId: packageId || null,
          narration: narrationText,
          savedAt: Date.now()
        }));
      } catch(e) {}
    }

    function restorePromptIfNeeded() {
      try {
        const saved = localStorage.getItem('wa_prompt_state');
        if (!saved) return false;
        const state = JSON.parse(saved);
        if (!state.text || state.text === '(prompt vazio)') return false;
        // Expira apos 2 horas
        if (state.savedAt && Date.now() - state.savedAt > 2 * 60 * 60 * 1000) {
          localStorage.removeItem('wa_prompt_state');
          return false;
        }
        const fakeParams = new URLSearchParams();
        fakeParams.set('text', state.text);
        if (state.image) fakeParams.set('image', state.image);
        if (state.packageId) fakeParams.set('packageId', state.packageId);
        if (state.narration) fakeParams.set('narration', state.narration);
        renderPromptView(fakeParams);
        return true;
      } catch(e) { return false; }
    }

    function clearPromptState() {
      try { localStorage.removeItem('wa_prompt_state'); } catch(e) {}
    }

    // ── PADRÃO ÚNICO DE CÓPIA: PROMPT + NARRAÇÃO + IMAGEM ──────────────────
    // Usado por TODOS os fluxos que geram prompt de vídeo (renderPromptView,
    // renderSingleUpload, showPromptDetail, Criador de Vídeo IA). Cada tela
    // só precisa preencher window._currentPrompt / _currentNarration /
    // _currentProductImage antes de chamar esta função, passando o id do
    // seu próprio elemento de status.
    function copyPromptAndImageCore(statusElId) {
      const st = document.getElementById(statusElId);
      const narration = window._currentNarration || '';
      const promptBlock = narration
        ? (window._currentPrompt || '') + '\n\nNarração: ' + narration
        : (window._currentPrompt || '');
      navigator.clipboard.writeText(promptBlock)
        .then(() => {
          if (window._currentProductImage) {
            openImageModal(window._currentProductImage);
            showStatus(st, 'Prompt + narração copiados! Salve a imagem abaixo.', 'ok');
          } else {
            showStatus(st, 'Prompt + narração copiados!', 'ok');
          }
        })
        .catch(() => showStatus(st, 'Não foi possível copiar. Selecione o texto manualmente.', 'err'));
    }

    function copyPromptAndImage() {
      copyPromptAndImageCore('promptStatus');
    }

    function openImageModal(imageUrl) {
      const modal = document.getElementById('imageModal');
      const img = document.getElementById('modalProductImage');
      const btn = document.getElementById('modalSaveBtn');
      if (!modal || !img || !btn) return;
      img.src = imageUrl;
      btn.href = imageUrl;
      modal.style.display = 'flex';
    }

    function closeImageModal() {
      const modal = document.getElementById('imageModal');
      if (modal) modal.style.display = 'none';
    }

    function copyNarration() {
      const st = document.getElementById('narrationStatus');
      navigator.clipboard.writeText(window._currentNarration || '')
        .then(() => showStatus(st, 'Narracao copiada!', 'ok'))
        .catch(() => showStatus(st, 'Nao foi possivel copiar.', 'err'));
    }

    function openYoutubeCreate() {
      const ua = navigator.userAgent || navigator.vendor || window.opera;
      const isIOS = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
      const isAndroid = /android/i.test(ua);
      if (isIOS) {
        window.open('https://apps.apple.com/br/app/youtube-create/id6476327393', '_blank');
      } else if (isAndroid) {
        window.open('https://play.google.com/store/apps/details?id=com.google.android.apps.youtube.producer', '_blank');
      } else {
        window.open('https://www.youtube.com/creators/create/youtube-create-app/', '_blank');
      }
    }

    function openKling() {
      const ua = navigator.userAgent;
      if (/iPad|iPhone|iPod/.test(ua)) {
        window.open('https://apps.apple.com/us/app/kling-ai-ai-image-video-maker/id6738049229', '_blank');
      } else if (/Android/.test(ua)) {
        window.open('https://play.google.com/store/apps/details?id=kling.ai.video.chat', '_blank');
      } else {
        window.open('https://kling.ai', '_blank');
      }
    }

    function openGemini() {
      const ua = navigator.userAgent || navigator.vendor || window.opera;
      const isIOS = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
      const isAndroid = /android/i.test(ua);
      if (isIOS) {
        window.open('https://apps.apple.com/us/app/google-gemini/id6477489729', '_blank');
      } else if (isAndroid) {
        window.open('https://play.google.com/store/apps/details?id=com.google.android.apps.bard', '_blank');
      } else {
        window.open('https://gemini.google.com', '_blank');
      }
    }

    function openGoogleFlow() {
      const ua = navigator.userAgent || navigator.vendor || window.opera;
      const isIOS = /iPad|iPhone|iPod/.test(ua) && !window.MSStream;
      const isAndroid = /android/i.test(ua);
      if (isIOS) {
        window.open('https://apps.apple.com/br/app/google-flow/id6751294549', '_blank');
      } else if (isAndroid) {
        window.open('https://play.google.com/store/apps/details?id=com.google.android.apps.labs.whisk', '_blank');
      } else {
        window.open('https://labs.google/flow', '_blank');
      }
    }

    function openGoogleVids() {
      window.open('https://vids.google.com', '_blank');
    }

    // Confirma que o vídeo já foi gerado e publicado pelo afiliado, sem
    // exigir upload de arquivo MP4 — o vídeo em si nunca era reaproveitado
    // pelo sistema, servia só de gatilho para o Push 2. Usada nos 3 fluxos
    // de criação (push1, push2, Criador de Vídeo).
    async function confirmVideoPronto(videoId, btnId, statusId) {
      const btn = document.getElementById(btnId);
      const st = document.getElementById(statusId);
      if (!videoId) {
        showStatus(st, 'Vídeo não identificado. Tente novamente.', 'err');
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Confirmando...';
      showStatus(st, 'Confirmando vídeo pronto...', 'info');
      try {
        const res = await fetch(API + '/api/video/' + videoId + '/confirm-ready', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + SESSION.token }
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao confirmar vídeo.');
        showStatus(st, 'Vídeo confirmado! Continue no fluxo normal do app.', 'ok');
        btn.textContent = 'Vídeo confirmado';
      } catch (e) {
        showStatus(st, 'Erro: ' + e.message, 'err');
        btn.disabled = false;
        btn.textContent = 'Vídeo pronto';
      }
    }

    async function doUploadFromPrompt() {
      const btn = document.getElementById('promptUploadBtn');
      const st = document.getElementById('promptUploadStatus');
      if (!window._currentPackageId) {
        showStatus(st, 'ID do pacote não encontrado. Acesse pelo push.', 'err');
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Confirmando...';
      showStatus(st, 'Aguarde, finalizando o pacote...', 'info');
      try {
        // 1. Busca o pacote para extrair o videoId
        const res = await fetch(API + '/api/packaging/' + window._currentPackageId, {
          headers: { 'Authorization': 'Bearer ' + SESSION.token }
        });
        const pkg = await res.json();
        if (!res.ok) throw new Error(pkg.error || 'Erro ao buscar pacote (status ' + res.status + ')');

        // Loga a estrutura real para diagnosticar onde está o videoId
        console.log('[doUpload] pkg response:', JSON.stringify(pkg));

        // Cobre todas as variações possíveis de estrutura do JSON
        const p = pkg.package || pkg.data || pkg;
        const videoId = p.video_id || p.videoId || p.video?.id || pkg.video_id || pkg.videoId;

        if (!videoId) {
          throw new Error('videoId não encontrado. JSON: ' + JSON.stringify(pkg).slice(0, 300));
        }

        // 2. Chama confirm-ready — o backend atualiza o status e dispara Push 2
        const res2 = await fetch(API + '/api/video/' + videoId + '/confirm-ready', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + SESSION.token }
        });
        const data2 = await res2.json();
        if (!res2.ok) throw new Error(data2.error || 'Erro ao confirmar vídeo.');

        showStatus(st, 'Vídeo confirmado! Aguarde o Push com legenda e hashtags.', 'ok');
        btn.textContent = 'Confirmado ✓';
      } catch(e) {
        showStatus(st, e.message, 'err');
        btn.disabled = false;
        btn.textContent = 'Vídeo pronto';
      }
    }

    async function renderPackageView(params) {
      hideAllCards();
      document.getElementById('pageSubtitle').style.display = 'block';
      document.getElementById('pageSubtitle').textContent = 'Conferir e publicar';
      document.getElementById('packageSection').style.display = 'block';
      const content = document.getElementById('packageContent');
      const packageId = params.get('id');

      if (!SESSION) {
        content.innerHTML = '<div class="status err" style="display:block;">Faça login no app para ver este pacote.</div>';
        return;
      }
      if (!packageId) {
        content.innerHTML = '<div class="status err" style="display:block;">Pacote não identificado.</div>';
        return;
      }

      try {
        const res = await fetch(API + '/api/packaging/ready', {
          headers: { 'Authorization': 'Bearer ' + SESSION.token }
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao buscar pacote');

        const pkg = (data.packages || []).find(p => String(p.id) === String(packageId));
        if (!pkg) throw new Error('Pacote não encontrado na lista de prontos');

        window._currentPackageCaption = pkg.caption || '';
        window._currentPackageLink = pkg.affiliate_link || '';

        content.innerHTML = `
          <div class="product-title">${escapeHtml(pkg.title || pkg.product_name || 'Produto')}</div>
          <div class="product-meta">R$ ${pkg.price || ''} • Status: ${escapeHtml(pkg.status)}</div>

          <div class="field-label">Título</div>
          <div class="prompt-box" style="max-height:80px;">${escapeHtml(pkg.title || '—')}</div>

          <div class="field-label">Legenda + Hashtags</div>
          <div class="prompt-box" style="max-height:120px;">${escapeHtml(pkg.caption || '—')}</div>

          <div class="field-label">Link de Afiliado</div>
          <div class="prompt-box" style="max-height:60px;">${escapeHtml(pkg.affiliate_link || '—')}</div>

          <button class="btn btn-secondary" onclick="copyPackageCaption()">Copiar Legenda + Hashtags</button>
          <button class="btn btn-secondary" onclick="openProductOnShopee()" style="margin-top:10px;">Favoritar na Shopee</button>
          <div class="status" id="copyPackageStatus"></div>

          <button class="btn" onclick="confirmPackage('${packageId}')" id="confirmBtn" style="margin-top:16px;">Confirmar Publicação</button>
          <div class="status" id="confirmStatus"></div>
        `;
      } catch(e) {
        content.innerHTML = '<div class="status err" style="display:block;"> ' + escapeHtml(e.message) + '</div>';
      }
    }

    async function confirmPackage(packageId) {
      const btn = document.getElementById('confirmBtn');
      const st = document.getElementById('confirmStatus');
      btn.disabled = true;
      btn.textContent = 'Confirmando...';
      try {
        const res = await fetch(API + '/api/packaging/' + packageId + '/confirm', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + SESSION.token }
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao confirmar');
        showStatus(st, 'Publicação confirmada!', 'ok');
        btn.textContent = 'Confirmado ';
        clearPromptState(); // limpa estado salvo — prompt já foi usado
      } catch(e) {
        showStatus(st, '' + e.message, 'err');
        btn.disabled = false;
        btn.textContent = 'Confirmar Publicação';
      }
    }

    function copyPackageCaption() {
      const st = document.getElementById('copyPackageStatus');
      navigator.clipboard.writeText(window._currentPackageCaption || '')
        .then(() => showStatus(st, 'Legenda e hashtags copiadas!', 'ok'))
        .catch(() => showStatus(st, 'Não foi possível copiar. Selecione o texto manualmente.', 'err'));
    }

    function openProductOnShopee() {
      const link = window._currentPackageLink;
      if (!link) {
        const st = document.getElementById('copyPackageStatus');
        showStatus(st, 'Link de afiliado não disponível.', 'err');
        return;
      }
      window.open(link, '_blank');
    }

    function showUploadScreen() {
      hideAllCards();
      document.getElementById('pageSubtitle').style.display = 'block';
      document.getElementById('pageSubtitle').textContent = 'Vídeos pendentes';
      document.getElementById('uploadSection').style.display = 'block';
      document.getElementById('bottomNav').style.display = 'flex';
      document.getElementById('headerActions').style.display = 'flex';
      setActiveNav('navProjetos');
      renderPendingList(document.getElementById('uploadContent'));
    }

    async function renderPendingList(content) {
      content.innerHTML = '<div class="loading">Carregando vídeos pendentes...</div>';

      if (!SESSION) {
        content.innerHTML = '<div class="status err" style="display:block;">Faça login para ver os vídeos pendentes.</div>';
        return;
      }

      try {
        const res = await fetch(API + '/api/video/pending', {
          headers: { 'Authorization': 'Bearer ' + SESSION.token }
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao buscar pendentes');

        if (!data.videos || data.videos.length === 0) {
          content.innerHTML = '<p class="empty-note">Nenhum vídeo pendente no momento.</p>';
          return;
        }

        window.__PENDING_VIDEOS = data.videos;

        content.innerHTML = '<div class="video-list">' + data.videos.map(v => {
          const cover = v.image_url || v.thumbnail_url;
          const bgStyle = cover ? `style="background-image:url('${cover}')"` : '';
          return `
            <div class="video-card" style="cursor:pointer;" onclick="renderSingleUpload(${v.id})">
              <div class="video-card-bg" ${bgStyle}></div>
              <div class="video-card-overlay">
                <div class="video-card-title">${escapeHtml(v.title || v.product_name || ('Vídeo #' + v.id))}</div>
                <div class="video-card-meta">
                  <span class="video-card-status">Pendente</span>
                </div>
              </div>
            </div>
          `;
        }).join('') + '</div>';
      } catch(e) {
        content.innerHTML = '<div class="status err" style="display:block;"> ' + escapeHtml(e.message) + '</div>';
      }
    }

    function renderSingleUpload(videoId) {
      const content = document.getElementById('uploadContent');
      const video = (window.__PENDING_VIDEOS || []).find(v => v.id === videoId) || {};

      window._currentPrompt = video.video_prompt || '';
      window._currentProductImage = video.image_url || '';
      window._currentNarration = video.narration || '';

      content.innerHTML = `
        <button class="btn btn-outline" onclick="showUploadScreen()" style="margin-bottom:16px;">← Ver outros pendentes</button>

        <div class="field-label" style="margin-top:0;">${escapeHtml(video.title || video.product_name || ('Vídeo #' + videoId))}</div>

        ${video.image_url ? `<img src="${video.image_url}" class="thumb" alt="Foto do produto">` : ''}

        ${video.video_prompt ? `
          <div class="field-label">Prompt do vídeo (YouTube Create)</div>
          <div class="prompt-box">${escapeHtml(video.video_prompt)}</div>
          ${video.narration ? `
          <div class="field-label" style="margin-top:10px;">Narração (PT-BR)</div>
          <div class="prompt-box" style="font-size:14px;color:rgba(255,255,255,0.75);">${escapeHtml(video.narration)}</div>
          ` : ''}
          <button class="btn" onclick="copyPromptAndImage()">Copiar Prompt + Imagem</button>
          <div style="margin-top:10px;display:flex;flex-direction:column;gap:8px;">
            <div style="font-size:11px;font-weight:600;color:rgba(255,255,255,0.4);letter-spacing:0.08em;text-align:center;">GERAR VÍDEO COM:</div>
            <button class="btn btn-secondary" onclick="openYoutubeCreate()">▶ YouTube Create</button>
            <button class="btn btn-secondary" onclick="openGemini()">✦ Gemini</button>
            <button class="btn btn-secondary" onclick="openGoogleFlow()">◆ Google Flow</button>
            <button class="btn btn-secondary" onclick="openGoogleVids()">▣ Google Vids</button>
            <button class="btn btn-secondary" onclick="openKling()">⚡ Kling AI</button>
          </div>
          <div class="status" id="promptStatus"></div>
        ` : ''}

        <div class="field-label" style="margin-top:22px;border-top:1px solid var(--border);padding-top:16px;">Já gerou o vídeo?</div>
        <button class="btn" id="uploadBtn" onclick="confirmVideoPronto(${videoId}, 'uploadBtn', 'uploadStatus')">Vídeo pronto</button>
        <div class="status" id="uploadStatus"></div>
      `;
    }

    // ===== TELA: PROMPTS PRONTOS (histórico permanente) =====
    function showPromptsScreen() {
      hideAllCards();
      document.getElementById('pageSubtitle').style.display = 'block';
      document.getElementById('pageSubtitle').textContent = 'Prompts Prontos';
      document.getElementById('promptsListSection').style.display = 'block';
      document.getElementById('bottomNav').style.display = 'flex';
      document.getElementById('headerActions').style.display = 'flex';
      setActiveNav('navProjetos');
      renderPromptsList();
    }

    async function renderPromptsList() {
      const content = document.getElementById('promptsListContent');
      content.innerHTML = '<div class="loading">Carregando prompts...</div>';

      if (!SESSION) {
        content.innerHTML = '<div class="status err" style="display:block;">Faça login para continuar.</div>';
        return;
      }

      try {
        const res = await fetch(API + '/api/ai/list', {
          headers: { 'Authorization': 'Bearer ' + SESSION.token }
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao buscar prompts');

        window.__PROMPTS_LIST = data.items || [];

        if (!window.__PROMPTS_LIST.length) {
          content.innerHTML = '<div class="status info" style="display:block;">Nenhum prompt gerado ainda. Vá em "Editar com IA" para criar um.</div>';
          return;
        }

        content.innerHTML = window.__PROMPTS_LIST.map(item => `
          <div class="prompt-box" style="display:flex;gap:10px;align-items:center;">
            <div style="flex:1;cursor:pointer;" onclick="showPromptDetail(${item.id})">
              ${item.image_url ? `<img src="${item.image_url}" style="width:44px;height:44px;object-fit:cover;border-radius:8px;float:left;margin-right:10px;">` : ''}
              <strong>${escapeHtml(item.title || item.product_name || ('Prompt #' + item.id))}</strong>
            </div>
            <button onclick="archivePrompt(${item.id})" title="Remover da lista" style="background:none;border:none;font-size: 19.5px;cursor:pointer;padding:6px;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg></button>
          </div>
        `).join('');
      } catch(e) {
        content.innerHTML = '<div class="status err" style="display:block;"> ' + escapeHtml(e.message) + '</div>';
      }
    }

    async function archivePrompt(contentId) {
      if (!confirm('Remover este prompt da lista? Ele não será mais exibido aqui.')) return;
      try {
        const res = await fetch(API + '/api/ai/' + contentId, {
          method: 'PATCH',
          headers: {
            'Authorization': 'Bearer ' + SESSION.token,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ archived: true })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao remover');
        renderPromptsList();
      } catch(e) {
        alert('' + e.message);
      }
    }

    function showPromptDetail(contentId) {
      hideAllCards();
      document.getElementById('pageSubtitle').style.display = 'block';
      document.getElementById('pageSubtitle').textContent = 'Prompt Pronto';
      document.getElementById('promptDetailSection').style.display = 'block';
      document.getElementById('bottomNav').style.display = 'flex';
      document.getElementById('headerActions').style.display = 'flex';
      setActiveNav('navProjetos');

      const item = (window.__PROMPTS_LIST || []).find(p => p.id === contentId);
      const content = document.getElementById('promptDetailContent');

      if (!item) {
        content.innerHTML = '<div class="status err" style="display:block;">Prompt não encontrado.</div>';
        return;
      }

      window._currentPrompt = item.video_prompt || '';
      window._currentProductImage = item.image_url || '';
      window._currentNarration = item.narration || '';
      window._currentPackageId = item.package_id || null;

      content.innerHTML = `
        <div class="field-label" style="margin-top:0;">${escapeHtml(item.title || item.product_name || '')}</div>
        ${item.image_url ? `<img src="${item.image_url}" class="thumb" alt="Foto do produto">` : ''}

        <div class="field-label">PROMPT DO VÍDEO (YOUTUBE CREATE)</div>
        <div class="prompt-box">${escapeHtml(item.video_prompt || '(sem prompt)')}</div>

        <button class="btn" onclick="copyPromptAndImage()">Copiar Prompt + Imagem</button>
        <div style="margin-top:10px;display:flex;flex-direction:column;gap:8px;">
          <div style="font-size:11px;font-weight:600;color:rgba(255,255,255,0.4);letter-spacing:0.08em;text-align:center;">GERAR VÍDEO COM:</div>
          <button class="btn btn-secondary" onclick="openYoutubeCreate()">▶ YouTube Create</button>
          <button class="btn btn-secondary" onclick="openGemini()">✦ Gemini</button>
          <button class="btn btn-secondary" onclick="openGoogleFlow()">◆ Google Flow</button>
          <button class="btn btn-secondary" onclick="openGoogleVids()">▣ Google Vids</button>
          <button class="btn btn-secondary" onclick="openKling()">⚡ Kling AI</button>
        </div>
        <div class="status" id="promptStatus"></div>
        ${item.package_id ? `
        <div style="margin-top:16px;border-top:1px solid rgba(255,255,255,0.08);padding-top:16px;">
          <div style="font-size:11px;font-weight:600;color:rgba(255,255,255,0.4);letter-spacing:0.08em;margin-bottom:10px;">JÁ GEROU O VÍDEO?</div>
          <button class="btn" id="promptUploadBtn" onclick="doUploadFromPrompt()">Vídeo pronto</button>
          <div class="status" id="promptUploadStatus"></div>
        </div>` : ''}
      `;
    }

    function downloadPromptFile(titleForFileName) {
      const text = window._currentPrompt || '';
      const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeName = (titleForFileName || 'prompt').replace(/[^a-z0-9]+/gi, '_').slice(0, 60);
      a.download = safeName + '.txt';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }

    function escapeHtml(str) {
      if (str === null || str === undefined) return '';
      return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    async function doLogin() {
      const email = document.getElementById('emailInput').value.trim();
      const pass  = document.getElementById('passInput').value;
      const btn   = document.getElementById('loginBtn');
      const st    = document.getElementById('loginStatus');
      if (!email || !pass) { showStatus(st, 'Preencha e-mail e senha.', 'err'); return; }
      btn.disabled = true;
      btn.textContent = 'Entrando...';
      showStatus(st, 'Autenticando...', 'info');
      try {
        const res = await fetch(API + '/api/affiliates/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password: pass })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao entrar');
        SESSION = data;
        localStorage.setItem('wa_session', JSON.stringify(SESSION));
        document.body.classList.remove('pre-login');
        _subAccounts = [];
        await _ensureSubAccounts();
        _goToDashOrOnboarding();
      } catch(e) {
        showStatus(st, e.message, 'err');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Entrar';
      }
    }

    function doLogout() {
      SESSION = null;
      _subAccounts = [];
      _activeSubAccount = null;
      try { sessionStorage.removeItem('wa_active_sub'); } catch(e) {}
      try { localStorage.removeItem('wa_active_sub'); localStorage.removeItem('wa_draft_vplink'); localStorage.removeItem('wa_draft_link'); localStorage.removeItem('wa_last_screen'); } catch(e) {}
      localStorage.removeItem('wa_session');
      document.body.classList.add('pre-login');
      hideAllCards();
      _updateSubAccountChip();
      document.getElementById('pageSubtitle').style.display = 'none';
      document.getElementById('loginSection').style.display = 'block';
    }

    async function _goToDashOrOnboarding() {
      refreshAdminStatus();
      if (!_subAccounts.length) {
        // Se nao carregou sub-contas, tenta uma vez mais antes de mostrar onboarding
        await _ensureSubAccounts();
      }
      if (!_subAccounts.length) {
        // Mesmo apos retry — se o afiliado tem sessao valida, provavelmente é erro de rede
        // Mostra dash com aviso em vez de onboarding (evita loop de reconexao Shopee)
        if (SESSION && SESSION.token) {
          showDash();
          const st = document.getElementById('dashStatus');
          if (st) { st.style.display = 'block'; st.textContent = 'Erro ao carregar dados. Verifique sua conexao e recarregue.'; st.style.color = '#F59E0B'; }
        } else {
          showOnboardingScreen();
        }
      } else {
        showDash();
      }
    }

    async function refreshAdminStatus() {
      const card = document.getElementById('adminInvitesCard');
      try {
        const res = await fetch(API + '/api/affiliates/me', {
          headers: { 'Authorization': 'Bearer ' + SESSION.token }
        });
        if (!res.ok) throw new Error('Nao foi possivel confirmar admin');
        const data = await res.json();
        IS_ADMIN = !!(data.affiliate && data.affiliate.is_admin);
      } catch (e) {
        // Em caso de qualquer erro, assume que NAO é admin (padrao seguro)
        IS_ADMIN = false;
      }
      if (card) card.style.display = IS_ADMIN ? 'block' : 'none';
    }

    function showOnboardingScreen() {
      hideAllCards();
      document.body.classList.remove('pre-login');
      document.getElementById('pageSubtitle').style.display = 'none';
      document.getElementById('onboardingSection').style.display = 'block';
      document.getElementById('bottomNav').style.display = 'none';
      document.getElementById('headerActions').style.display = 'none';
      const st = document.getElementById('onboardStatus');
      if (st) { st.style.display = 'none'; st.textContent = ''; }
      const fi = document.getElementById('onboardScreenshotInput');
      if (fi) fi.value = '';
    }

    async function doOnboardConnect() {
      const fileInput = document.getElementById('onboardScreenshotInput');
      const btn = document.getElementById('onboardBtn');
      const st = document.getElementById('onboardStatus');
      if (!fileInput.files || fileInput.files.length === 0) {
        showStatus(st, 'Selecione o print da tela "Meu API" primeiro.', 'err');
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Conectando...';
      showStatus(st, 'Lendo o print e conectando sua conta...', 'info');
      try {
        const formData = new FormData();
        formData.append('image', fileInput.files[0]);
        const res = await fetch(API + '/api/subaccounts/onboard', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + SESSION.token },
          body: formData
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao conectar');
        showStatus(st, 'Conectado com sucesso!', 'ok');
        _subAccounts = [];
        await _ensureSubAccounts();
        setTimeout(() => { showDash(); }, 900);
      } catch(e) {
        showStatus(st, e.message, 'err');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Conectar automaticamente';
      }
    }

    function showDash() {
      hideAllCards();
      document.getElementById('pageSubtitle').style.display = 'none';
      document.getElementById('dashSection').style.display = 'block';
      document.getElementById('bottomNav').style.display = 'flex';
      document.getElementById('headerActions').style.display = 'flex';
      setActiveNav('navInicio');
      loadHeroCarousel();
      loadReadyVideoGallery();
      _pwMaybeAutoOpen();
    }

    function showAccountScreen() {
      hideAllCards();
      document.getElementById('pageSubtitle').style.display = 'none';
      document.getElementById('accountSection').style.display = 'block';
      document.getElementById('bottomNav').style.display = 'flex';
      document.getElementById('headerActions').style.display = 'flex';
      setActiveNav('navVoce');
      const info = document.getElementById('affiliateInfo');
      if (SESSION) {
        info.innerHTML = '<strong>' + (SESSION.affiliate && SESSION.affiliate.name ? SESSION.affiliate.name : SESSION.name || 'Afiliado') + '</strong>' + (SESSION.affiliate && SESSION.affiliate.email ? SESSION.affiliate.email : SESSION.email || '');
      }
      checkPushStatus();
      renderSubAccountList();
      loadPendingApprovals();
    }

    async function loadHeroCarousel() {
      const hero = document.getElementById('heroCarousel');
      if (heroTimer) clearInterval(heroTimer);
      hero.innerHTML = '<div class="loading">Carregando...</div>';
      if (!SESSION) return;

      let videos = [];
      try {
        const res = await fetch(API + '/api/video/ready', {
          headers: { 'Authorization': 'Bearer ' + SESSION.token }
        });
        const data = await res.json();
        videos = (data.videos || []).slice(0, 5);
      } catch(e) { /* segue com fallback */ }

      heroSlides = videos.length > 0 ? videos : [null];
      heroIndex = 0;

      const slidesHtml = heroSlides.map((v, i) => {
        const cover = v ? (v.thumbnail_url || v.image_url) : '';
        const bg = cover ? `style="background-image:url('${cover}')"` : '';
        return `<div class="hero-slide ${i === 0 ? 'active' : ''}" data-i="${i}" ${bg}></div>`;
      }).join('');

      const dotsHtml = heroSlides.length > 1
        ? `<div class="hero-dots">${heroSlides.map((_, i) => `<div class="hero-dot ${i === 0 ? 'active' : ''}" data-dot="${i}"></div>`).join('')}</div>`
        : '';

      hero.innerHTML = `
        ${slidesHtml}
        <div class="hero-glow"></div>
        <div class="hero-content">
          <span class="hero-badge">✦ NOVO</span>
          <div class="hero-title">Editor com IA</div>
          <div class="hero-sub">Crie, edite e publique vídeos incríveis com Inteligência Artificial.</div>
          <button class="hero-cta" onclick="showVideoCreatorScreen()">
            <div class="hero-cta-icon">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5"><path d="m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"/></svg>
            </div>
            Criar projeto →
          </button>
        </div>
        ${dotsHtml}
        ${heroSlides.length > 1 ? '<button class="hero-nav" onclick="advanceHero()">›</button>' : ''}
      `;

      if (heroSlides.length > 1) {
        heroTimer = setInterval(advanceHero, 4500);
      }
    }

    function advanceHero() {
      const hero = document.getElementById('heroCarousel');
      const slides = hero.querySelectorAll('.hero-slide');
      const dots = hero.querySelectorAll('.hero-dot');
      if (slides.length === 0) return;
      slides[heroIndex].classList.remove('active');
      if (dots[heroIndex]) dots[heroIndex].classList.remove('active');
      heroIndex = (heroIndex + 1) % slides.length;
      slides[heroIndex].classList.add('active');
      if (dots[heroIndex]) dots[heroIndex].classList.add('active');
    }

    async function loadReadyVideoGallery() {
      const list = document.getElementById('readyVideoGrid');
      if (!SESSION) return;
      try {
        const res = await fetch(API + '/api/video/ready', {
          headers: { 'Authorization': 'Bearer ' + SESSION.token }
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao carregar vídeos');

        const videos = data.videos || [];
        if (videos.length === 0) {
          list.innerHTML = '<p class="empty-note">Nenhum vídeo pronto ainda. Gere um vídeo pra começar.</p>';
          return;
        }

        list.innerHTML = videos.slice(0, 6).map(v => {
          const cover = v.thumbnail_url || v.image_url;
          const bgStyle = cover ? `background-image:url('${cover}')` : 'background:#1a1a1a';
          const statusLabel = v.package_status === 'confirmed' ? '✓ Publicado' : '📦 Pronto para publicar';
          const views = v.views ? (v.views > 999 ? (v.views/1000).toFixed(1) + 'mil' : v.views) : '';
          const likes = v.likes || '';
          return `
            <div class="video-card" onclick="window.location.href='?view=package&id=${v.package_id}'">
              <div style="position:absolute;inset:0;${bgStyle};background-size:cover;background-position:center;opacity:0.75;"></div>
              <div style="position:absolute;inset:0;background:linear-gradient(to right,rgba(0,0,0,0.8) 0%,rgba(0,0,0,0.3) 60%,transparent 100%);"></div>
              <div style="position:absolute;top:10px;right:10px;background:rgba(0,0,0,0.5);backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,0.1);border-radius:100px;padding:5px 8px;color:#fff;font-size:16px;cursor:pointer;">⋯</div>
              <div style="position:absolute;bottom:0;left:0;right:0;padding:14px 16px;">
                <div style="font-size:15px;font-weight:700;color:#fff;line-height:1.3;margin-bottom:6px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;">${escapeHtml(v.title || v.product_name || 'Vídeo')}</div>
                <div style="display:inline-flex;align-items:center;gap:5px;background:rgba(0,0,0,0.6);backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,0.1);border-radius:100px;padding:3px 10px;font-size:11.5px;font-weight:600;color:rgba(255,255,255,0.8);">${statusLabel}</div>
              </div>
              ${views || likes ? `<div style="position:absolute;bottom:14px;right:14px;display:flex;gap:8px;">
                ${views ? `<div style="display:flex;align-items:center;gap:3px;background:rgba(0,0,0,0.55);backdrop-filter:blur(8px);border-radius:100px;padding:3px 8px;font-size:11px;font-weight:600;color:rgba(255,255,255,0.7);">▶ ${views}</div>` : ''}
                ${likes ? `<div style="display:flex;align-items:center;gap:3px;background:rgba(0,0,0,0.55);backdrop-filter:blur(8px);border-radius:100px;padding:3px 8px;font-size:11px;font-weight:600;color:rgba(255,255,255,0.7);">♥ ${likes}</div>` : ''}
              </div>` : ''}
            </div>
          `;
        }).join('');
      } catch (e) {
        list.innerHTML = '<p class="empty-note">Não foi possível carregar os vídeos.</p>';
      }
    }

    function showComingSoon(featureName) {
      alert(featureName + ' — em breve! ');
    }

    function showSettingsScreen() {
      hideAllCards();
      document.getElementById('pageSubtitle').style.display = 'block';
      document.getElementById('pageSubtitle').textContent = 'Configurações';
      document.getElementById('settingsMenuSection').style.display = 'block';
      document.getElementById('bottomNav').style.display = 'flex';
      document.getElementById('headerActions').style.display = 'flex';
      setActiveNav(null);
    }

    function showCalendarScreen() {
      hideAllCards();
      document.getElementById('pageSubtitle').style.display = 'block';
      document.getElementById('pageSubtitle').textContent = 'Calendário Editorial';
      document.getElementById('settingsSection').style.display = 'block';
      document.getElementById('bottomNav').style.display = 'flex';
      document.getElementById('headerActions').style.display = 'flex';
      setActiveNav(null);
      renderSettingsScreen();
    }

    function showAppsScreen() {
      hideAllCards();
      document.getElementById('pageSubtitle').style.display = 'block';
      document.getElementById('pageSubtitle').textContent = 'Apps & Integrações';
      document.getElementById('appsSection').style.display = 'block';
      document.getElementById('bottomNav').style.display = 'flex';
      document.getElementById('headerActions').style.display = 'flex';
      setActiveNav(null);
      loadAppsNtfyTopic();
      vgCarregar();
    }

    let _currentSubAccountId = null;

    function showLogin() {
      hideAllCards();
      document.getElementById('loginSection').style.display = 'block';
      document.getElementById('headerActions').style.display = 'none';
      document.getElementById('bottomNav').style.display = 'none';
    }

    function showRegister() {
      hideAllCards();
      document.getElementById('registerSection').style.display = 'block';
      document.getElementById('headerActions').style.display = 'none';
      document.getElementById('bottomNav').style.display = 'none';
    }

    async function doRegister() {
      const btn = document.getElementById('registerBtn');
      const st = document.getElementById('registerStatus');
      const code = document.getElementById('regCodeInput').value.trim();
      const name = document.getElementById('regNameInput').value.trim();
      const email = document.getElementById('regEmailInput').value.trim();
      const password = document.getElementById('regPassInput').value;
      if (!code || !name || !email || !password) {
        showStatus(st, 'Preencha todos os campos.', 'err'); return;
      }
      btn.disabled = true; btn.textContent = 'Cadastrando...';
      try {
        const res = await fetch(API + '/api/invites/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, name, email, password })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao cadastrar');
        showStatus(st, 'Cadastro realizado! Aguarde aprovação do administrador.', 'ok');
        btn.textContent = 'Cadastrado!';
        setTimeout(() => { window.history.replaceState({}, "", "/"); showLogin(); }, 3000);
      } catch(e) {
        showStatus(st, '' + e.message, 'err');
        btn.disabled = false; btn.textContent = 'Cadastrar';
      }
    }

    async function generateInviteCode() {
      if (!SESSION) return;
      const btn = document.getElementById('genInviteBtn');
      const box = document.getElementById('inviteCodeBox');
      btn.disabled = true; btn.textContent = 'Gerando...';
      try {
        const res = await fetch(API + '/api/invites/generate', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + SESSION.token }
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        const link = window.location.origin + window.location.pathname + '?invite=' + data.code;
        box.style.display = 'block';
        document.getElementById('inviteCodeText').textContent = link;
        btn.textContent = 'Novo convite';
        btn.disabled = false;
      } catch(e) {
        btn.textContent = 'Gerar convite';
        btn.disabled = false;
        alert('Erro: ' + e.message);
      }
    }

    function copyInviteCode() {
      const text = document.getElementById('inviteCodeText').textContent;
      navigator.clipboard.writeText(text).then(() => {
        document.getElementById('copyInviteBtn').textContent = 'Copiado!';
        setTimeout(() => document.getElementById('copyInviteBtn').textContent = 'Copiar', 2000);
      });
    }

    async function loadPendingApprovals() {
      if (!SESSION) return;
      const box = document.getElementById('pendingApprovalsBox');
      box.innerHTML = '<div class="loading">Carregando...</div>';
      try {
        const res = await fetch(API + '/api/invites/pending', {
          headers: { 'Authorization': 'Bearer ' + SESSION.token }
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        if (!data.pending.length) {
          box.innerHTML = '<div style="font-size: 14.5px;color:var(--text-faint);padding:8px 0;">Nenhum cadastro pendente.</div>';
          return;
        }
        box.innerHTML = data.pending.map(p => `
          <div class="subaccount-item" style="flex-direction:column;align-items:flex-start;gap:8px;">
            <div style="display:flex;align-items:center;gap:10px;width:100%;">
              <div class="sub-account-dropdown-avatar">${p.name[0].toUpperCase()}</div>
              <div style="flex:1;">
                <div style="font-weight:700;font-size: 14.5px;">${escapeHtml(p.name)}</div>
                <div style="font-size: 12.5px;color:var(--text-faint);">${escapeHtml(p.email)}</div>
              </div>
            </div>
            <div style="display:flex;gap:8px;width:100%;">
              <button class="btn" style="flex:1;padding:8px;font-size: 13.5px;" onclick="approveUser(${p.id})">Aprovar</button>
              <button class="btn btn-secondary" style="flex:1;padding:8px;font-size: 13.5px;" onclick="rejectUser(${p.id})">Rejeitar</button>
            </div>
          </div>
        `).join('');
      } catch(e) {
        box.innerHTML = '<div style="font-size: 14.5px;color:var(--red);">Erro: ' + e.message + '</div>';
      }
    }

    async function approveUser(id) {
      if (!SESSION) return;
      try {
        const res = await fetch(API + '/api/invites/approve/' + id, {
          method: 'PATCH',
          headers: { 'Authorization': 'Bearer ' + SESSION.token }
        });
        if (!res.ok) throw new Error('Erro ao aprovar');
        loadPendingApprovals();
      } catch(e) { alert('Erro: ' + e.message); }
    }

    async function rejectUser(id) {
      if (!SESSION) return;
      try {
        const res = await fetch(API + '/api/invites/reject/' + id, {
          method: 'PATCH',
          headers: { 'Authorization': 'Bearer ' + SESSION.token }
        });
        if (!res.ok) throw new Error('Erro ao rejeitar');
        loadPendingApprovals();
      } catch(e) { alert('Erro: ' + e.message); }
    }

    function showAiSettingsScreen() {
      hideAllCards();
      document.getElementById('pageSubtitle').style.display = 'block';
      document.getElementById('pageSubtitle').textContent = 'Ajustes de IA';
      document.getElementById('aiSettingsSection').style.display = 'block';
      document.getElementById('bottomNav').style.display = 'flex';
      document.getElementById('headerActions').style.display = 'flex';
      setActiveNav(null);
      renderAiSettingsScreen();
    }

    async function renderAiSettingsScreen() {
      const content = document.getElementById('aiSettingsContent');
      content.innerHTML = '<div class="loading">Carregando...</div>';
      if (!SESSION) {
        content.innerHTML = '<div class="status err" style="display:block;">Faça login para configurar.</div>';
        return;
      }
      const subId = (_activeSubAccount && _activeSubAccount.id) || (SESSION.affiliate && SESSION.affiliate.id) || SESSION.id;
      if (!subId) {
        content.innerHTML = '<div class="status err" style="display:block;">&#10060; Nenhuma conta selecionada. Volte ao início e selecione uma conta.</div>';
        return;
      }
      try {
        const res = await fetch(API + '/api/subaccounts/' + subId + '/ai-settings', {
          headers: { 'Authorization': 'Bearer ' + SESSION.token }
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao carregar ajustes');
        const s = data.settings || {};
        content.innerHTML = renderAiSettingsLayout(s, subId);
      } catch(e) {
        content.innerHTML = '<div class="status err" style="display:block;">&#10060; ' + escapeHtml(e.message) + '</div>';
      }
    }

    function renderAiSettingsLayout(s, subId) {
      return `
        <div class="cal-hero">
          <div class="cal-hero-ico">
            <svg width="130" height="130" viewBox="0 0 130 130" fill="none" xmlns="http://www.w3.org/2000/svg">
              <ellipse cx="65" cy="124" rx="40" ry="6" fill="rgba(200,0,0,0.2)"/>
              <circle cx="65" cy="58" r="36" fill="#1a0000" stroke="#cc1010" stroke-width="1.5"/>
              <circle cx="65" cy="58" r="22" fill="#2a0000" stroke="#cc1010" stroke-width="1"/>
              <path d="M55 58c0-5.5 4.5-10 10-10s10 4.5 10 10-4.5 10-10 10-10-4.5-10-10z" fill="#cc1010" opacity="0.9"/>
              <path d="M58 44v-8M72 44v-8M50 50l-6-4M80 50l6-4M50 66l-6 4M80 66l6 4" stroke="#ff4444" stroke-width="2" stroke-linecap="round"/>
              <rect x="59" y="80" width="12" height="24" rx="4" fill="#cc1010"/>
              <rect x="55" y="100" width="20" height="6" rx="3" fill="#880808"/>
            </svg>
          </div>
          <div class="cal-hero-title">Ajustes de IA</div>
          <div class="cal-hero-desc">Configure como a IA gera conteúdo para esta conta.</div>
        </div>

        <div class="cal-day-card">
          <div class="cal-day-card-head">
            <h3>Conteúdo</h3>
            <span class="cal-status-badge active">Texto</span>
          </div>
          <div class="cal-category-row">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
            Tom e estilo do conteúdo
          </div>

          <div class="field-label">Tom de voz</div>
          <select id="ais-tom" onchange="aiSettingsPreviewChips()">
            <option value="descontraido" ${(!s.tom || s.tom==='descontraido') ? 'selected' : ''}>Descontraído</option>
            <option value="vendedor" ${s.tom==='vendedor' ? 'selected' : ''}>Vendedor</option>
            <option value="formal" ${s.tom==='formal' ? 'selected' : ''}>Formal</option>
          </select>

          <div class="field-label">Foco do conteúdo</div>
          <select id="ais-foco" onchange="aiSettingsPreviewChips()">
            <option value="beneficio" ${(!s.foco || s.foco==='beneficio') ? 'selected' : ''}>Destacar benefício</option>
            <option value="preco" ${s.foco==='preco' ? 'selected' : ''}>Destacar preço</option>
            <option value="urgencia" ${s.foco==='urgencia' ? 'selected' : ''}>Criar urgência</option>
          </select>

          <div class="field-label">Tamanho do texto</div>
          <select id="ais-tamanho" onchange="aiSettingsPreviewChips()">
            <option value="curto" ${s.tamanho==='curto' ? 'selected' : ''}>Curto</option>
            <option value="medio" ${(!s.tamanho || s.tamanho==='medio') ? 'selected' : ''}>Médio</option>
            <option value="longo" ${s.tamanho==='longo' ? 'selected' : ''}>Longo</option>
          </select>

          <div class="field-label">Público-alvo (texto livre)</div>
          <input type="text" id="ais-publico" placeholder="Ex: mães de primeira viagem, gamers..." value="${escapeHtml(s.publico || '')}">

          <div class="cal-chips" id="ais-chips-texto">
            <div class="cal-chip">
              <div class="cal-chip-ico"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4 9.5-9.5z"/></svg></div>
              <div class="cal-chip-label">Tom</div>
              <div class="cal-chip-value" id="ais-chip-tom">${s.tom || 'descontraido'}</div>
            </div>
            <div class="cal-chip">
              <div class="cal-chip-ico"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v4l3 3"/></svg></div>
              <div class="cal-chip-label">Foco</div>
              <div class="cal-chip-value" id="ais-chip-foco">${s.foco || 'beneficio'}</div>
            </div>
            <div class="cal-chip">
              <div class="cal-chip-ico"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h16M4 12h10M4 18h6"/></svg></div>
              <div class="cal-chip-label">Tamanho</div>
              <div class="cal-chip-value" id="ais-chip-tamanho">${s.tamanho || 'medio'}</div>
            </div>
          </div>
        </div>

        <div class="cal-day-card">
          <div class="cal-day-card-head">
            <h3>Vídeo / Prompt</h3>
            <span class="cal-status-badge active">Vídeo</span>
          </div>
          <div class="cal-category-row">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="3"/><path d="m10 9 6 3-6 3V9Z" fill="currentColor" stroke="none"/></svg>
            Estilo visual e formato
          </div>

          <div class="field-label">Estilo visual</div>
          <select id="ais-estilo">
            <option value="dinamico" ${(!s.estilo_video || s.estilo_video==='dinamico') ? 'selected' : ''}>Dinâmico</option>
            <option value="minimalista" ${s.estilo_video==='minimalista' ? 'selected' : ''}>Minimalista</option>
            <option value="elegante" ${s.estilo_video==='elegante' ? 'selected' : ''}>Elegante</option>
          </select>

          <div class="field-label">Duração alvo do vídeo</div>
          <select id="ais-duracao">
            <option value="15" ${s.duracao_video===15 || s.duracao_video==='15' ? 'selected' : ''}>15 segundos</option>
            <option value="30" ${(!s.duracao_video || s.duracao_video===30 || s.duracao_video==='30') ? 'selected' : ''}>30 segundos</option>
            <option value="60" ${s.duracao_video===60 || s.duracao_video==='60' ? 'selected' : ''}>60 segundos</option>
          </select>

          <div class="field-label">Narração</div>
          <select id="ais-narracao">
            <option value="sim" ${(!s.narracao || s.narracao==='sim') ? 'selected' : ''}>Com narração</option>
            <option value="nao" ${s.narracao==='nao' ? 'selected' : ''}>Sem narração</option>
          </select>

          <div class="field-label">Gancho inicial</div>
          <select id="ais-gancho">
            <option value="pergunta" ${(!s.gancho || s.gancho==='pergunta') ? 'selected' : ''}>Pergunta</option>
            <option value="afirmacao" ${s.gancho==='afirmacao' ? 'selected' : ''}>Afirmação</option>
            <option value="numero" ${s.gancho==='numero' ? 'selected' : ''}>Número / dado</option>
          </select>

          <div class="field-label">Presença humana no vídeo</div>
          <select id="ais-presenca" onchange="aiSettingsTogglePessoa()">
            <option value="sem_humano" ${(!s.presenca_humana || s.presenca_humana==='sem_humano') ? 'selected' : ''}>Sem pessoas (só produto)</option>
            <option value="mao_segurando" ${s.presenca_humana==='mao_segurando' ? 'selected' : ''}>Mão segurando o produto</option>
            <option value="pessoa_usando" ${s.presenca_humana==='pessoa_usando' ? 'selected' : ''}>Pessoa usando o produto</option>
          </select>

          <div id="ais-pessoa-detalhes" style="display:${(s.presenca_humana && s.presenca_humana!=='sem_humano') ? 'block' : 'none'};">
            <div class="field-label">Gênero da pessoa</div>
            <select id="ais-genero">
              <option value="indiferente" ${(!s.genero_pessoa || s.genero_pessoa==='indiferente') ? 'selected' : ''}>Indiferente</option>
              <option value="homem" ${s.genero_pessoa==='homem' ? 'selected' : ''}>Homem</option>
              <option value="mulher" ${s.genero_pessoa==='mulher' ? 'selected' : ''}>Mulher</option>
            </select>

            <div class="field-label">Faixa etária</div>
            <select id="ais-idade">
              <option value="indiferente" ${(!s.idade_pessoa || s.idade_pessoa==='indiferente') ? 'selected' : ''}>Indiferente</option>
              <option value="jovem" ${s.idade_pessoa==='jovem' ? 'selected' : ''}>Jovem (18-25)</option>
              <option value="adulto" ${s.idade_pessoa==='adulto' ? 'selected' : ''}>Adulto (25-45)</option>
              <option value="maduro" ${s.idade_pessoa==='maduro' ? 'selected' : ''}>Maduro (45+)</option>
            </select>
          </div>

          <div class="field-label">Fotos do produto no prompt</div>
          <select id="ais-fotos">
            <option value="1" ${(!s.fotos_prompt || s.fotos_prompt===1 || s.fotos_prompt==='1') ? 'selected' : ''}>1 foto</option>
            <option value="2" ${(s.fotos_prompt===2 || s.fotos_prompt==='2') ? 'selected' : ''}>2 fotos</option>
            <option value="3" ${(s.fotos_prompt===3 || s.fotos_prompt==='3') ? 'selected' : ''}>3 fotos</option>
          </select>
        </div>

        <div class="cal-day-card">
          <div class="cal-day-card-head">
            <h3>Personalização</h3>
            <span class="cal-status-badge inactive">Opcional</span>
          </div>
          <div class="cal-category-row">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
            Instruções extras para a IA
          </div>
          <div class="field-label" style="margin-top:0;">Instruções livres (aplicadas em todo conteúdo gerado)</div>
          <textarea id="ais-instrucoes" rows="4" placeholder="Ex: sempre mencione frete grátis, público são mecânicos profissionais, use gírias jovens..." style="width:100%; background:var(--surface-2); border:1px solid var(--border); border-radius:12px; padding:14px 16px; color:#fff; font-family:inherit; font-size:0.95rem; resize:vertical; margin-bottom:8px;">${escapeHtml(s.instrucoes_extras || '')}</textarea>
          <div style="font-size:0.75rem; color:var(--text-faint); line-height:1.4;">Essas instruções são adicionadas ao final de todos os textos e do prompt de vídeo gerados pela IA.</div>
        </div>

        <div class="cal-day-card">
          <div class="cal-day-card-head">
            <h3>Chave de IA</h3>
            <span class="cal-status-badge inactive">Opcional</span>
          </div>
          <div class="cal-category-row">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4.5"/><path d="M11.3 11.7 20 3M16.5 6.5 19 9M14 9l2 2"/></svg>
            Chave OpenRouter desta conta
          </div>
          <div class="field-label">Enviar print da página de chaves do OpenRouter</div>
          <input type="file" id="openrouterScreenshotInput" accept="image/jpeg,image/png" style="margin-bottom:12px; color:#fff;">
          <button class="btn btn-secondary" onclick="doOcrOpenRouterKey(${subId})" id="ocrOpenRouterBtn"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px;margin-right:6px"><path d="M4 20 14 10"/><path d="m13 9 2-2 2 2-2 2z"/><path d="M18 4v2.5M16.75 5.25h2.5"/><path d="M5.5 13v2M4.5 14h2"/></svg>Ler chave com IA</button>
          <div class="status" id="ocrOpenRouterStatus"></div>
          <div class="field-label">API Key OpenRouter (deixe vazio para usar a chave global)</div>
          <input type="password" id="ais-openrouter-key" placeholder="sk-or-..." value="${escapeHtml(s.openrouter_api_key || '')}">
          <div style="font-size: 0.83rem; color:var(--text-faint); margin-bottom:14px; line-height:1.4;">Se não configurada, o sistema usa a chave global do servidor automaticamente.</div>
        </div>

        <div class="status" id="ais-status"></div>
        <button class="btn" onclick="saveAiSettings(${subId})" style="margin-bottom:32px;">Salvar Ajustes de IA</button>
      `;
    }

    async function doOcrOpenRouterKey(subId) {
      const fileInput = document.getElementById('openrouterScreenshotInput');
      const btn = document.getElementById('ocrOpenRouterBtn');
      const st = document.getElementById('ocrOpenRouterStatus');
      if (!fileInput.files || fileInput.files.length === 0) {
        showStatus(st, 'Selecione uma imagem primeiro.', 'err');
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Lendo imagem...';
      showStatus(st, 'A IA está lendo o print, aguarde...', 'info');
      try {
        const formData = new FormData();
        formData.append('image', fileInput.files[0]);
        const res = await fetch(API + '/api/subaccounts/' + subId + '/ocr-openrouter-key', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + SESSION.token },
          body: formData
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao ler imagem');
        if (!data.api_key) {
          showStatus(st, 'Não foi possível encontrar a chave nessa imagem. Tente outro print ou cole manualmente.', 'err');
          return;
        }
        document.getElementById('ais-openrouter-key').value = data.api_key;
        showStatus(st, 'Chave extraída! Confira antes de salvar.', 'ok');
      } catch(e) {
        showStatus(st, '' + e.message, 'err');
      } finally {
        btn.disabled = false;
        btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px;margin-right:6px"><path d="M4 20 14 10"/><path d="m13 9 2-2 2 2-2 2z"/><path d="M18 4v2.5M16.75 5.25h2.5"/><path d="M5.5 13v2M4.5 14h2"/></svg>Ler chave com IA';
      }
    }

    function aiSettingsPreviewChips() {
      const tom = document.getElementById('ais-tom');
      const foco = document.getElementById('ais-foco');
      const tamanho = document.getElementById('ais-tamanho');
      if (tom) document.getElementById('ais-chip-tom').textContent = tom.value;
      if (foco) document.getElementById('ais-chip-foco').textContent = foco.value;
      if (tamanho) document.getElementById('ais-chip-tamanho').textContent = tamanho.value;
    }

    function aiSettingsTogglePessoa() {
      const presenca = document.getElementById('ais-presenca');
      const detalhes = document.getElementById('ais-pessoa-detalhes');
      if (!presenca || !detalhes) return;
      detalhes.style.display = presenca.value === 'sem_humano' ? 'none' : 'block';
    }

    async function saveAiSettings(subId) {
      const st = document.getElementById('ais-status');
      const btn = document.querySelector('#aiSettingsContent .btn');
      if (!SESSION) return;
      btn.disabled = true;
      btn.textContent = 'Salvando...';
      const payload = {
        tom: document.getElementById('ais-tom').value,
        foco: document.getElementById('ais-foco').value,
        tamanho: document.getElementById('ais-tamanho').value,
        publico: document.getElementById('ais-publico').value.trim(),
        estilo_video: document.getElementById('ais-estilo').value,
        duracao_video: parseInt(document.getElementById('ais-duracao').value),
        narracao: document.getElementById('ais-narracao').value,
        gancho: document.getElementById('ais-gancho').value,
        presenca_humana: document.getElementById('ais-presenca').value,
        genero_pessoa: document.getElementById('ais-genero').value,
        idade_pessoa: document.getElementById('ais-idade').value,
        fotos_prompt: parseInt(document.getElementById('ais-fotos').value),
        instrucoes_extras: document.getElementById('ais-instrucoes').value.trim(),
        openrouter_api_key: document.getElementById('ais-openrouter-key').value.trim()
      };
      try {
        const res = await fetch(API + '/api/subaccounts/' + subId + '/ai-settings', {
          method: 'PATCH',
          headers: { 'Authorization': 'Bearer ' + SESSION.token, 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao salvar');
        showStatus(st, 'Ajustes salvos com sucesso!', 'ok');
      } catch(e) {
        showStatus(st, '' + e.message, 'err');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Salvar Ajustes de IA';
      }
    }

    function showApiAfiliadoScreen() {
      hideAllCards();
      document.getElementById('pageSubtitle').style.display = 'block';
      document.getElementById('pageSubtitle').textContent = 'API Afiliado';
      document.getElementById('apiAfiliadoSection').style.display = 'block';
      document.getElementById('bottomNav').style.display = 'flex';
      document.getElementById('headerActions').style.display = 'flex';
      setActiveNav(null);
      renderApiAfiliadoScreen();
    }

    async function renderApiAfiliadoScreen() {
      const content = document.getElementById('apiAfiliadoContent');
      content.innerHTML = '<div class="loading">Carregando...</div>';
      if (!SESSION) {
        content.innerHTML = '<div class="status err" style="display:block;">Faça login para configurar.</div>';
        return;
      }
      await _ensureSubAccounts();
      const subs = _subAccounts;
      if (!subs.length) {
        content.innerHTML = '<div class="status info" style="display:block;">Nenhuma sub-conta encontrada. Crie uma em Conta → Nova sub-conta.</div>';
        return;
      }
      // usa a sub-conta ativa, ou a primeira
      const sub = (_activeSubAccount && subs.find(s => s.id === _activeSubAccount.id)) || subs[0];
      _currentSubAccountId = sub.id;

      // seletor de sub-conta se houver mais de uma
      const selectorHtml = subs.length > 1 ? `
        <div class="field-label" style="margin-top:0;">Sub-conta</div>
        <select id="apiSubSelect" onchange="onApiSubChange(this.value)" style="margin-bottom:16px;">
          ${subs.map(s => `<option value="${s.id}" ${s.id === sub.id ? 'selected' : ''}>${escapeHtml(s.name)}</option>`).join('')}
        </select>
      ` : `
        <div class="field-label" style="margin-top:0;">Sub-conta</div>
        <div class="prompt-box" style="max-height:52px;margin-bottom:16px;">${escapeHtml(sub.name)}</div>
      `;

      content.innerHTML = `
        ${selectorHtml}
        <div class="field-label">Enviar print da tela "Meu API" da Shopee</div>
        <input type="file" id="apiScreenshotInput" accept="image/jpeg,image/png" style="margin-bottom:12px; color:#fff;">
        <button class="btn btn-secondary" onclick="doOcrExtract()" id="ocrBtn"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px;margin-right:6px"><path d="M4 20 14 10"/><path d="m13 9 2-2 2 2-2 2z"/><path d="M18 4v2.5M16.75 5.25h2.5"/><path d="M5.5 13v2M4.5 14h2"/></svg>Ler print com IA</button>
        <div class="status" id="ocrStatus"></div>
        <div class="field-label" style="margin-top:20px;">App ID</div>
        <input type="text" id="appIdInput" placeholder="AppID da Shopee" value="${escapeHtml(sub.shopee_app_id || '')}">
        <div class="field-label">App Secret</div>
        <input type="password" id="appSecretInput" placeholder="Deixe em branco para manter o atual">
        <button class="btn" onclick="saveCredentials()" id="saveCredsBtn" style="margin-top:12px;"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px;margin-right:6px"><path d="M5 3h11l3 3v15H5V3Z"/><path d="M8 3v6h8V3M8 21v-7h8v7"/></svg>Salvar Credenciais</button>
        <div class="status" id="saveCredsStatus"></div>
      `;
    }

    function onApiSubChange(subId) {
      const sub = _subAccounts.find(s => String(s.id) === String(subId));
      if (!sub) return;
      _currentSubAccountId = sub.id;
      _saveActiveSubAccount(sub);
      // atualiza campos com dados da sub selecionada
      document.getElementById('appIdInput').value = sub.shopee_app_id || '';
      document.getElementById('appSecretInput').value = '';
    }

    async function doOcrExtract() {
      const fileInput = document.getElementById('apiScreenshotInput');
      const btn = document.getElementById('ocrBtn');
      const st = document.getElementById('ocrStatus');
      if (!fileInput.files || fileInput.files.length === 0) {
        showStatus(st, 'Selecione uma imagem primeiro.', 'err');
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Lendo imagem...';
      showStatus(st, 'A IA está lendo o print, aguarde...', 'info');
      try {
        const formData = new FormData();
        formData.append('image', fileInput.files[0]);
        const res = await fetch(API + '/api/subaccounts/' + _currentSubAccountId + '/ocr-credentials', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + SESSION.token },
          body: formData
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao ler imagem');
        const extracted = data.extracted || {};
        if (extracted.appId) document.getElementById('appIdInput').value = extracted.appId;
        if (extracted.appSecret) document.getElementById('appSecretInput').value = extracted.appSecret;
        showStatus(st, 'Dados extraídos! Confira antes de salvar.', 'ok');
      } catch(e) {
        showStatus(st, '' + e.message, 'err');
      } finally {
        btn.disabled = false;
        btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px;margin-right:6px"><path d="M4 20 14 10"/><path d="m13 9 2-2 2 2-2 2z"/><path d="M18 4v2.5M16.75 5.25h2.5"/><path d="M5.5 13v2M4.5 14h2"/></svg>Ler print com IA';
      }
    }

    async function saveCredentials() {
      const btn = document.getElementById('saveCredsBtn');
      const st = document.getElementById('saveCredsStatus');
      const appId = document.getElementById('appIdInput').value.trim();
      const appSecret = document.getElementById('appSecretInput').value.trim();
      btn.disabled = true;
      btn.textContent = 'Salvando...';
      try {
        const res = await fetch(API + '/api/subaccounts/' + _currentSubAccountId + '/credentials', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + SESSION.token
          },
          body: JSON.stringify({
            shopeeAppId: appId || null,
            shopeeAppSecret: appSecret || null,
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao salvar');
        showStatus(st, 'Credenciais salvas!', 'ok');
      } catch(e) {
        showStatus(st, '' + e.message, 'err');
      } finally {
        btn.disabled = false;
        btn.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px;margin-right:6px"><path d="M5 3h11l3 3v15H5V3Z"/><path d="M8 3v6h8V3M8 21v-7h8v7"/></svg>Salvar Credenciais';
      }
    }

function showSearchNowScreen() {
      hideAllCards();
      document.getElementById('pageSubtitle').style.display = 'none';
      document.getElementById('searchNowSection').style.display = 'block';
      document.getElementById('bottomNav').style.display = 'flex';
      document.getElementById('headerActions').style.display = 'flex';
      setActiveNav(null);
      const st = document.getElementById('searchNowStatus');
      if (st) { st.style.display = 'none'; st.textContent = ''; }
      // Popula o dropdown de categoria com TODAS as categorias reais —
      // antes ficavam 6 fixas no HTML, desatualizadas em relação às 34
      // categorias que o calendário já usa. Mesma fonte de dados dos dois
      // lugares (window.__SETTINGS_CATEGORIES), garantindo consistência.
      _populateSearchNowCategories();
    }

    async function _populateSearchNowCategories() {
      const sel = document.getElementById('sn-category');
      if (!sel) return;
      let categories = window.__SETTINGS_CATEGORIES;
      if (!categories || categories.length === 0) {
        try {
          const res = await fetch(API + '/api/settings/categories', {
            headers: { 'Authorization': 'Bearer ' + SESSION.token }
          });
          const data = await res.json();
          categories = data.categories || [];
          window.__SETTINGS_CATEGORIES = categories;
        } catch (e) {
          console.warn('[SearchNow] Não foi possível carregar categorias:', e.message);
          categories = [];
        }
      }
      const valorAtual = sel.value;
      sel.innerHTML = categories.map(c =>
        `<option value="${c.key}">${escapeHtml(c.label)}</option>`
      ).join('');
      if (valorAtual && categories.some(c => c.key === valorAtual)) {
        sel.value = valorAtual;
      }
    }

    async function doSearchNow() {
      const btn = document.getElementById('searchNowBtn');
      const st = document.getElementById('searchNowStatus');
      const category = document.getElementById('sn-category').value;
      const priceMin = document.getElementById('sn-pricemin').value;
      const priceMax = document.getElementById('sn-pricemax').value;
      const commissionMin = document.getElementById('sn-commission').value;

      btn.disabled = true;
      btn.textContent = 'Buscando...';
      showStatus(st, 'Buscando produtos na Shopee e gerando conteúdo... isso pode levar até 1 minuto.', 'info');

      try {
        const subAccountId = await ensureSubAccountId();
        const res = await fetch(API + '/api/products/search-now', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + SESSION.token
          },
          body: JSON.stringify({
            subAccountId,
            category,
            priceMin: priceMin ? parseFloat(priceMin) : 0,
            priceMax: priceMax ? parseFloat(priceMax) : null,
            commissionMin: commissionMin ? parseFloat(commissionMin) : 0,
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao buscar produto');

        const fallbackMsg = data.ownKeyFailed ? ' Sua chave OpenRouter própria falhou nesta geração, usamos a IA global.' : '';
        showStatus(st, 'Produto "' + data.product.name + '" encontrado e gerado! Confira o push que acabou de chegar.' + fallbackMsg, 'ok');
      } catch(e) {
        showStatus(st, '' + e.message, 'err');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Buscar e Gerar Agora';
      }
    }

    function showAnuncioExpressScreen() {
      hideAllCards();
      document.getElementById('pageSubtitle').style.display = 'block';
      document.getElementById('pageSubtitle').textContent = 'Anúncio Express';
      document.getElementById('anuncioExpressSection').style.display = 'block';
      document.getElementById('bottomNav').style.display = 'flex';
      if (typeof rlRenderHistorico === 'function') rlRenderHistorico();
      document.getElementById('headerActions').style.display = 'flex';
      setActiveNav(null);
    }

    function showVideosPublicadosScreen() {
      hideAllCards();
      document.getElementById('pageSubtitle').style.display = 'block';
      document.getElementById('pageSubtitle').textContent = 'Vídeos Publicados';
      document.getElementById('videosPublicadosSection').style.display = 'block';
      document.getElementById('bottomNav').style.display = 'flex';
      document.getElementById('headerActions').style.display = 'flex';
      setActiveNav(null);
    }

    function showPincarAnuncioScreen() {
      hideAllCards();
      document.getElementById('pageSubtitle').style.display = 'block';
      document.getElementById('pageSubtitle').textContent = 'Print do Anúncio';
      document.getElementById('pincarAnuncioSection').style.display = 'block';
      document.getElementById('bottomNav').style.display = 'flex';
      document.getElementById('headerActions').style.display = 'flex';
      setActiveNav(null);
      _saveLastScreen('pincar');
      const st = document.getElementById('pincarStatus');
      if (st) { st.style.display = 'none'; st.textContent = ''; }
    }

    function showLinkAnuncioScreen() {
      hideAllCards();
      document.getElementById('pageSubtitle').style.display = 'block';
      document.getElementById('pageSubtitle').textContent = 'Colar Link do Produto';
      document.getElementById('linkAnuncioSection').style.display = 'block';
      document.getElementById('bottomNav').style.display = 'flex';
      document.getElementById('headerActions').style.display = 'flex';
      setActiveNav(null);
      _saveLastScreen('link');
      const _li = document.getElementById('linkAnuncioInput');
      if (_li && !_li.value) { try { const d = localStorage.getItem('wa_draft_link'); if (d) _li.value = d; } catch(e) {} }
      const st = document.getElementById('linkAnuncioStatus');
      if (st) { st.style.display = 'none'; st.textContent = ''; }
    }


    // ═══════════════════════════════════════════════
    // BARRA DE PROGRESSO (anel + etapas) — Link e Print
    // Reaproveita o visual do Criar Vídeo (.vc-check-item)
    // ═══════════════════════════════════════════════
    const _waProg = {};

    function waProgStart(statusEl, key, steps) {
      waProgStop(key);
      if (statusEl) { statusEl.style.display = 'none'; statusEl.textContent = ''; }
      let host = document.getElementById('waProg-' + key);
      if (!host) {
        host = document.createElement('div');
        host.id = 'waProg-' + key;
        statusEl.parentNode.insertBefore(host, statusEl);
      }
      const C = 289; // circunferência do anel (r=46)
      host.style.display = 'block';
      host.innerHTML =
        '<div style="display:flex;flex-direction:column;align-items:center;padding:18px 0 4px;">' +
          '<div style="position:relative;width:110px;height:110px;">' +
            '<svg width="110" height="110" style="transform:rotate(-90deg);">' +
              '<circle cx="55" cy="55" r="46" fill="none" stroke="rgba(255,255,255,0.06)" stroke-width="6"/>' +
              '<circle id="waProgRing-' + key + '" cx="55" cy="55" r="46" fill="none" stroke="#ff1f1f" stroke-width="6" stroke-linecap="round" stroke-dasharray="' + C + '" stroke-dashoffset="' + C + '" style="transition:stroke-dashoffset .5s cubic-bezier(.4,0,.2,1);"/>' +
            '</svg>' +
            '<div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;">' +
              '<span id="waProgPct-' + key + '" style="font-size:1.6rem;font-weight:800;color:#fff;letter-spacing:-1px;">0%</span>' +
            '</div>' +
          '</div>' +
          '<div class="vc-checklist" style="margin-top:10px;">' +
            steps.map(function(t, i) {
              return '<div class="vc-check-item" id="waProgS-' + key + '-' + i + '">' +
                '<div class="vc-check-icon"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/></svg></div>' +
                '<div class="vc-check-texts"><div class="vc-check-title">' + t[0] + '</div><div class="vc-check-sub">' + t[1] + '</div></div></div>';
            }).join('') +
          '</div>' +
          '<div style="font-size:12px;color:rgba(255,255,255,0.3);margin-top:6px;">Pode levar até 1 minuto. Não feche esta tela.</div>' +
        '</div>';

      const st = { pct: 0, n: steps.length, C: C };
      const paint = function() {
        const ring = document.getElementById('waProgRing-' + key);
        const pctEl = document.getElementById('waProgPct-' + key);
        if (ring) ring.style.strokeDashoffset = C - (C * st.pct / 100);
        if (pctEl) pctEl.textContent = Math.floor(st.pct) + '%';
        const cur = Math.min(st.n - 1, Math.floor(st.pct / (100 / st.n)));
        for (let i = 0; i < st.n; i++) {
          const el = document.getElementById('waProgS-' + key + '-' + i);
          if (el) el.className = 'vc-check-item' + (i < cur ? ' done' : (i === cur ? ' active' : ''));
        }
      };
      st.paint = paint;
      paint();
      // Avança rápido no começo e desacelera; nunca passa de 92% até a resposta chegar
      st.timer = setInterval(function() {
        st.pct += Math.max(0.15, (92 - st.pct) * 0.035);
        if (st.pct > 92) st.pct = 92;
        paint();
      }, 400);
      _waProg[key] = st;
    }

    function waProgStop(key) {
      const st = _waProg[key];
      if (st) { clearInterval(st.timer); delete _waProg[key]; }
    }

    // ok=true: completa em 100% e some; ok=false: some na hora (erro aparece no status)
    function waProgFinish(key, ok, cb) {
      const st = _waProg[key];
      const host = document.getElementById('waProg-' + key);
      const done = function() { if (host) { host.style.display = 'none'; host.innerHTML = ''; } if (cb) cb(); };
      if (!st || !ok) { waProgStop(key); done(); return; }
      clearInterval(st.timer);
      st.pct = 100; st.paint();
      for (let i = 0; i < st.n; i++) {
        const el = document.getElementById('waProgS-' + key + '-' + i);
        if (el) el.className = 'vc-check-item done';
      }
      delete _waProg[key];
      setTimeout(done, 900);
    }

    const WA_STEPS_LINK = [
      ['Lendo o link', 'Identificando o produto...'],
      ['Buscando o produto na Shopee', 'Pegando nome, preço e fotos...'],
      ['Gerando textos', 'Criando o conteúdo com IA...'],
      ['Finalizando', 'Salvando e avisando você...']
    ];
    const WA_STEPS_PRINT = [
      ['Lendo o anúncio', 'Reconhecendo o produto no print...'],
      ['Buscando o produto na Shopee', 'Pegando nome, preço e fotos...'],
      ['Gerando textos', 'Criando o conteúdo com IA...'],
      ['Finalizando', 'Salvando e avisando você...']
    ];

    // Mostra o prompt pronto na própria tela (não depende do aviso chegar no celular).
    function waShowPrompt(st, prompt, narration) {
      if (!st || !prompt) return;
      const old = document.getElementById(st.id + 'Prompt'); if (old) old.remove();
      const box = document.createElement('div');
      box.id = st.id + 'Prompt';
      box.style.cssText = 'margin-top:12px;';
      const ta = document.createElement('textarea');
      ta.readOnly = true; ta.value = prompt; ta.rows = 8;
      ta.style.cssText = 'width:100%;box-sizing:border-box;border-radius:10px;padding:10px;font-size:0.85rem;background:#1a1a1a;color:#fff;border:1px solid #333;';
      const b = document.createElement('button');
      b.className = 'btn'; b.style.cssText = 'margin-top:8px;width:100%;'; b.textContent = 'Copiar prompt';
      b.onclick = function() {
        const done = function() { b.textContent = 'Copiado!'; setTimeout(function() { b.textContent = 'Copiar prompt'; }, 2000); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(ta.value).then(done, function() { ta.select(); document.execCommand('copy'); done(); });
        else { ta.select(); document.execCommand('copy'); done(); }
      };
      box.appendChild(ta); box.appendChild(b);
      st.parentNode.insertBefore(box, st.nextSibling);
    }

    async function doLinkAnuncio() {
      const input = document.getElementById('linkAnuncioInput');
      const btn = document.getElementById('linkAnuncioBtnSubmit');
      const st = document.getElementById('linkAnuncioStatus');
      const link = input.value.trim();
      if (!link) {
        showStatus(st, 'Cole o link do produto primeiro.', 'err');
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Processando...';
      waProgStart(st, 'link', WA_STEPS_LINK);
      try {
        const res = await fetch(API + '/api/products/from-link', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + SESSION.token, 'Content-Type': 'application/json' },
          body: JSON.stringify({ link, subAccountId: _activeSubAccount ? _activeSubAccount.id : undefined })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao processar link');
        input.value = '';
        try { localStorage.removeItem('wa_draft_link'); } catch(e) {}
        const okMsg = 'Produto "' + data.product.name.substring(0, 50) + '" encontrado! O prompt está logo abaixo (e o aviso chega no celular).';
        waProgFinish('link', true, function() { showStatus(st, okMsg, 'ok'); st.style.display = ''; waShowPrompt(st, data.videoPrompt, data.narration); });
      } catch(e) {
        waProgFinish('link', false);
        showStatus(st, '' + e.message, 'err'); st.style.display = '';
      } finally {
        btn.disabled = false;
        btn.textContent = 'Gerar com este Link';
      }
    }

    async function doPincarAnuncio() {
      const fileInput = document.getElementById('adScreenshotInput');
      const btn = document.getElementById('pincarBtn');
      const st = document.getElementById('pincarStatus');
      if (!fileInput.files || fileInput.files.length === 0) {
        showStatus(st, 'Selecione o print do anúncio primeiro.', 'err');
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Processando...';
      waProgStart(st, 'print', WA_STEPS_PRINT);
      try {
        const formData = new FormData();
        formData.append('image', fileInput.files[0]);
        if (_activeSubAccount && _activeSubAccount.id) formData.append('subAccountId', _activeSubAccount.id);
        const res = await fetch(API + '/api/products/from-screenshot', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + SESSION.token },
          body: formData
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao processar anúncio');
        fileInput.value = '';
        const okMsg = 'Produto "' + data.productNameDetected + '" pinçado! O prompt está logo abaixo (e o aviso chega no celular).';
        waProgFinish('print', true, function() { showStatus(st, okMsg, 'ok'); st.style.display = ''; waShowPrompt(st, data.videoPrompt, data.narration); });
      } catch(e) {
        waProgFinish('print', false);
        showStatus(st, '' + e.message, 'err'); st.style.display = '';
      } finally {
        btn.disabled = false;
        btn.textContent = 'Pinçar este Anúncio';
      }
    }

    const CAL_DAY_ABBR = { 0: 'Dom', 1: 'Seg', 2: 'Ter', 3: 'Qua', 4: 'Qui', 5: 'Sex', 6: 'Sáb' };
    let _calActiveDay = 0;

    // Cache: sub-conta ativa tem chave OpenRouter própria configurada?
    let _calHasOwnOpenRouter = false;

    async function _refreshOpenRouterFlag(subId) {
      _calHasOwnOpenRouter = false;
      if (!subId || !SESSION) return;
      try {
        const res = await fetch(API + '/api/subaccounts/' + subId + '/ai-settings', {
          headers: { 'Authorization': 'Bearer ' + SESSION.token }
        });
        if (!res.ok) return;
        const data = await res.json();
        const key = data.settings && data.settings.openrouter_api_key;
        _calHasOwnOpenRouter = !!(key && String(key).trim()) || IS_ADMIN;
      } catch(e) {
        // silencioso — se falhar, assume sem chave própria (limite de 3 prevalece)
      }
    }

    function openOpenRouterLimitModal() {
      document.getElementById('openRouterLimitModal').classList.add('open');
    }

    function closeOpenRouterLimitModal(e) {
      if (e && e.target !== e.currentTarget) return;
      document.getElementById('openRouterLimitModal').classList.remove('open');
    }

    function goToOpenRouterSetup() {
      closeOpenRouterLimitModal();
      closeDaySheet();
      showAppsScreen();
    }

    async function renderSettingsScreen() {
      const content = document.getElementById('settingsContent');
      content.innerHTML = '<div class="loading">Carregando configurações...</div>';

      if (!SESSION) {
        content.innerHTML = '<div class="status err" style="display:block;">Faça login para configurar.</div>';
        return;
      }

      await _ensureSubAccounts();
      if (!_activeSubAccount) {
        content.innerHTML = '<div class="status err" style="display:block;">Nenhuma sub-conta encontrada. Crie uma sub-conta antes de configurar o calendário.</div>';
        return;
      }

      try {
        const [catRes, schedRes] = await Promise.all([
          fetch(API + '/api/settings/categories', {
            headers: { 'Authorization': 'Bearer ' + SESSION.token }
          }),
          fetch(API + '/api/settings/schedule?subAccountId=' + _activeSubAccount.id, {
            headers: { 'Authorization': 'Bearer ' + SESSION.token }
          })
        ]);
        const catData = await catRes.json();
        const schedData = await schedRes.json();
        if (!catRes.ok) throw new Error(catData.error || 'Erro ao buscar categorias');
        if (!schedRes.ok) throw new Error(schedData.error || 'Erro ao buscar calendário');

        window.__SETTINGS_CATEGORIES = catData.categories || [];
        window.__SETTINGS_SCHEDULE = schedData.schedule || [];

        const today = new Date().getDay();
        _calActiveDay = window.__SETTINGS_SCHEDULE.some(d => d.day_of_week === today) ? today : (window.__SETTINGS_SCHEDULE[0] || {}).day_of_week || 0;

        content.innerHTML = renderCalendarLayout();

        // Não bloqueia a renderização — atualiza a flag em paralelo
        _refreshOpenRouterFlag(_activeSubAccount.id);
      } catch(e) {
        content.innerHTML = '<div class="status err" style="display:block;"> ' + escapeHtml(e.message) + '</div>';
      }
    }

    function renderCalendarLayout() {
      const schedule = window.__SETTINGS_SCHEDULE || [];
      return `
        <div class="cal-hero">
          <div class="cal-hero-ico">
<svg width="155" height="155" viewBox="0 0 155 155" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="bodyGrad" x1="20" y1="30" x2="135" y2="155" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#3a0000"/>
      <stop offset="100%" stop-color="#1a0000"/>
    </linearGradient>
    <linearGradient id="topGrad" x1="20" y1="20" x2="135" y2="55" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#cc1010"/>
      <stop offset="100%" stop-color="#880808"/>
    </linearGradient>
    <filter id="glow" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="4" result="blur"/>
      <feMerge><feMergeNode in="blur"/><feMergeNode in="SourceGraphic"/></feMerge>
    </filter>
  </defs>
  <!-- Shadow -->
  <ellipse cx="78" cy="148" rx="48" ry="7" fill="rgba(200,0,0,0.25)"/>
  <!-- Calendar body -->
  <rect x="18" y="38" width="119" height="102" rx="10" fill="url(#bodyGrad)" stroke="#cc1010" stroke-width="1.5"/>
  <!-- Top bar (red) -->
  <rect x="18" y="38" width="119" height="36" rx="10" fill="url(#topGrad)"/>
  <rect x="18" y="58" width="119" height="16" fill="#880808"/>
  <!-- Rings -->
  <rect x="44" y="24" width="10" height="28" rx="5" fill="#cc1010"/>
  <rect x="44" y="24" width="10" height="28" rx="5" fill="none" stroke="#ff4444" stroke-width="1"/>
  <rect x="101" y="24" width="10" height="28" rx="5" fill="#cc1010"/>
  <rect x="101" y="24" width="10" height="28" rx="5" fill="none" stroke="#ff4444" stroke-width="1"/>
  <!-- Grid dots - row 1 -->
  <rect x="34" y="90" width="16" height="14" rx="3" fill="#cc1010" opacity="0.9"/>
  <rect x="62" y="90" width="16" height="14" rx="3" fill="#cc1010" opacity="0.9"/>
  <rect x="90" y="90" width="16" height="14" rx="3" fill="#cc1010" opacity="0.9"/>
  <rect x="105" y="90" width="16" height="14" rx="3" fill="#cc1010" opacity="0.5"/>
  <!-- Grid dots - row 2 -->
  <rect x="34" y="112" width="16" height="14" rx="3" fill="#cc1010" opacity="0.7"/>
  <rect x="62" y="112" width="16" height="14" rx="3" fill="#cc1010" opacity="0.7"/>
  <rect x="90" y="112" width="16" height="14" rx="3" fill="#cc1010" opacity="0.3"/>
  <!-- Shine -->
  <rect x="22" y="42" width="111" height="6" rx="4" fill="rgba(255,100,100,0.18)"/>
</svg>
</div>
          <div class="cal-hero-title">Agenda Inteligente</div>
          <div class="cal-hero-desc">Automatize quais produtos sua IA publica em cada dia.</div>
          <button class="cal-hero-btn" onclick="showNewScheduleSheet && showNewScheduleSheet()">+ &nbsp;Novo agendamento</button>
        </div>

        <div class="cal-tabs" id="calTabs">
          ${schedule.map(d => `<div class="cal-tab ${d.day_of_week === _calActiveDay ? 'active' : ''}" onclick="switchCalDay(${d.day_of_week})">${CAL_DAY_ABBR[d.day_of_week]}</div>`).join('')}
        </div>

        <div id="calDayCardWrap">${renderCalDayCard(_calActiveDay)}</div>

        <div class="cal-summary-title">Todos os dias · Resumo</div>
        <div class="cal-summary-scroll" id="calSummaryScroll">
          ${schedule.map(d => renderCalSummaryCard(d)).join('')}
        </div>
      `;
    }

    function getCategoryLabel(key) {
      if (!key) return 'Categoria aleatória';
      const categories = window.__SETTINGS_CATEGORIES || [];
      const found = categories.find(c => c.key === key);
      return found ? found.label : key;
    }

    function renderCalDayCard(dayOfWeek) {
      const schedule = window.__SETTINGS_SCHEDULE || [];
      const day = schedule.find(d => d.day_of_week === dayOfWeek);
      if (!day) return '<div class="empty-note">Dia não encontrado.</div>';

      const slots = day.slots || [];
      const activeCount = slots.filter(s => s.active).length;

      return `
        <div class="cal-day-card" id="calDayCard-${day.day_of_week}">
          <div class="cal-day-card-head">
            <h3>${escapeHtml(day.day_label)}</h3>
            <span class="cal-status-badge ${activeCount > 0 ? 'active' : 'inactive'}">${activeCount} de ${slots.length} horários ativos</span>
          </div>

          <div class="cal-slot-list">
            ${slots.map(slot => renderCalSlotRow(day.day_of_week, slot)).join('')}
          </div>

          <button class="cal-edit-link" onclick="openNewSlotSheet(${day.day_of_week})">
            Adicionar horário
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>
          </button>
        </div>
      `;
    }

    function renderCalSlotRow(dayOfWeek, slot) {
      const videos = slot.videos || 1;
      return `
        <div class="cal-slot-row ${slot.active ? '' : 'cal-slot-inactive'}" onclick="openSlotSheet(${dayOfWeek}, '${slot.horario}')">
          <div class="cal-slot-time">${slot.horario}</div>
          <div class="cal-slot-info">
            <div class="cal-slot-cat">${escapeHtml(getCategoryLabel(slot.category))}</div>
            <div class="cal-slot-meta">${videos} vídeo${videos === 1 ? '' : 's'} · <span class="${slot.is_default ? 'cal-slot-tag-default' : 'cal-slot-tag-edited'}">${slot.is_default ? 'Padrão' : 'Editado'}</span></div>
          </div>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="cal-slot-chevron"><path d="M9 6l6 6-6 6"/></svg>
        </div>
      `;
    }

    function renderCalSummaryCard(day) {
      const slots = day.slots || [];
      const activeCount = slots.filter(s => s.active).length;
      const totalVideos = slots.filter(s => s.active).reduce((sum, s) => sum + (s.videos || 1), 0);
      return `
        <div class="cal-summary-card ${day.day_of_week === _calActiveDay ? 'active' : ''}" onclick="switchCalDay(${day.day_of_week})">
          <div class="day-abbr">${CAL_DAY_ABBR[day.day_of_week]}</div>
          <div class="cat-name">${activeCount} horário${activeCount === 1 ? '' : 's'}</div>
          <div class="stat-line"><b>${totalVideos}</b> vídeos/dia</div>
        </div>
      `;
    }

    function fmtNum(n) {
      const v = parseFloat(n);
      if (isNaN(v)) return '0';
      return v % 1 === 0 ? String(v) : v.toFixed(2).replace(/\.?0+$/, '');
    }

    function switchCalDay(dayOfWeek) {
      _calActiveDay = dayOfWeek;
      document.querySelectorAll('#calTabs .cal-tab').forEach((el, i) => {
        const schedule = window.__SETTINGS_SCHEDULE || [];
        el.classList.toggle('active', schedule[i] && schedule[i].day_of_week === dayOfWeek);
      });
      document.getElementById('calDayCardWrap').innerHTML = renderCalDayCard(dayOfWeek);
      document.getElementById('calSummaryScroll').innerHTML = (window.__SETTINGS_SCHEDULE || []).map(d => renderCalSummaryCard(d)).join('');
    }

    // horario === null/undefined → modo "novo horário" (cria um slot extra no dia)
    function _renderSlotSheet(dayOfWeek, slot, isNew) {
      const categories = window.__SETTINGS_CATEGORIES || [];
      const options = categories.map(c =>
        `<option value="${c.key}" ${c.key === slot.category ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
      ).join('');
      const commissionPercent = (parseFloat(slot.commission_min || 0) * 100).toFixed(0);
      const slotKey = isNew ? '__new__' : slot.horario;

      document.getElementById('daySheetContent').innerHTML = `
        <h2>${isNew ? 'Novo horário' : slot.horario}</h2>
        <label class="day-active-label">
          <input type="checkbox" id="sheet-active-${slotKey}" ${slot.active ? 'checked' : ''}>
          Horário ativo
        </label>
        ${isNew ? `
        <span class="sheet-label" style="display:block;margin-bottom:8px;">Horário</span>
        <div class="sheet-num-box" style="margin-bottom:16px;">
          <input type="time" id="sheet-horario-${slotKey}" value="09:00" style="font-size:1.1rem;font-weight:700;color:#fff;background:transparent;border:none;outline:none;width:100%;">
        </div>
        ` : ''}
        <span class="sheet-label" style="display:block;margin-bottom:8px;">Categoria</span>
        <select id="sheet-category-${slotKey}" style="margin-bottom:16px;">
          <option value="">— Categoria aleatória (padrão) —</option>
          ${options}
        </select>
        <div class="field-grid">
          <div>
            <span class="sheet-label">Preço mínimo (R$)</span>
            <div class="sheet-num-box"><input type="number" step="0.01" min="0" id="sheet-pricemin-${slotKey}" value="${slot.price_min}"></div>
          </div>
          <div>
            <span class="sheet-label">Preço máximo (R$)</span>
            <div class="sheet-num-box"><input type="number" step="0.01" min="0" id="sheet-pricemax-${slotKey}" value="${slot.price_max}"></div>
          </div>
        </div>
        <div class="field-grid">
          <div>
            <span class="sheet-label">Comissão mínima (%)</span>
            <div class="sheet-num-box"><input type="number" step="1" min="0" max="100" id="sheet-commission-${slotKey}" value="${commissionPercent}"></div>
          </div>
          <div>
            <span class="sheet-label">Vídeos neste horário</span>
            <div class="sheet-num-box"><input type="number" step="1" min="1" max="10" id="sheet-videos-${slotKey}" value="${slot.videos || 1}"></div>
          </div>
        </div>
        <div class="status" id="sheet-status-${slotKey}"></div>
        <div class="sheet-btn-row">
          <button class="btn btn-outline" onclick="closeDaySheet()">Cancelar</button>
          <button class="btn" onclick="${isNew ? `saveNewSlot(${dayOfWeek})` : `saveScheduleSlot(${dayOfWeek}, '${slot.horario}')`}">${isNew ? 'Criar horário' : 'Salvar alterações'}</button>
        </div>
        ${(!isNew && !slot.is_default) ? `
        <button class="cal-reset-link" onclick="${slot.is_default_horario ? `resetScheduleSlot(${dayOfWeek}, '${slot.horario}')` : `excluirHorarioExtra(${dayOfWeek}, '${slot.horario}')`}">${slot.is_default_horario ? 'Restaurar para o padrão' : '🗑️ Excluir horário'}</button>
        ` : ''}
      `;
      document.getElementById('daySheetOverlay').classList.add('open');
    }

    function openSlotSheet(dayOfWeek, horario) {
      const schedule = window.__SETTINGS_SCHEDULE || [];
      const day = schedule.find(d => d.day_of_week === dayOfWeek);
      if (!day) return;
      const slot = (day.slots || []).find(s => s.horario === horario);
      if (!slot) return;
      _renderSlotSheet(dayOfWeek, slot, false);
    }

    function openNewSlotSheet(dayOfWeek) {
      const blankSlot = { horario: '', category: null, price_min: 0, price_max: 99999, commission_min: 0, videos: 1, active: true, is_default: false };
      _renderSlotSheet(dayOfWeek, blankSlot, true);
    }

    function closeDaySheet(e) {
      if (e && e.target !== e.currentTarget) return;
      document.getElementById('daySheetOverlay').classList.remove('open');
    }

    function _readSlotForm(slotKey, isNew) {
      const category = document.getElementById('sheet-category-' + slotKey).value || null;
      const price_min = parseFloat(document.getElementById('sheet-pricemin-' + slotKey).value) || 0;
      const price_max = parseFloat(document.getElementById('sheet-pricemax-' + slotKey).value) || 99999;
      const commissionPercent = parseFloat(document.getElementById('sheet-commission-' + slotKey).value) || 0;
      const videos = parseInt(document.getElementById('sheet-videos-' + slotKey).value) || 1;
      const active = document.getElementById('sheet-active-' + slotKey).checked;
      const horario = isNew ? (document.getElementById('sheet-horario-' + slotKey)?.value || '09:00') : null;
      return { category, price_min, price_max, commission_min: commissionPercent / 100, videos, active, horario };
    }

    async function _submitSlot(dayOfWeek, horarioOriginal, horarioParaEnviar, formData, statusEl, btn) {
      const schedule = window.__SETTINGS_SCHEDULE || [];
      const day = schedule.find(d => d.day_of_week === dayOfWeek);
      const outrosSlots = day ? (day.slots || []).filter(s => s.horario !== horarioOriginal) : [];
      const totalVideosNoDia = outrosSlots.filter(s => s.active).reduce((sum, s) => sum + (s.videos || 1), 0)
        + (formData.active ? formData.videos : 0);

      if (totalVideosNoDia > 3 && !_calHasOwnOpenRouter) {
        openOpenRouterLimitModal();
        return false;
      }
      if (!_activeSubAccount) {
        showStatus(statusEl, 'Nenhuma sub-conta ativa.', 'err');
        return false;
      }

      // Aviso se agendamento for para menos de 7 minutos a partir de agora
      const agoraMinutos = (() => {
        const now = new Date();
        const sp = new Date(now.toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' }));
        return sp.getHours() * 60 + sp.getMinutes();
      })();
      const [hh, mm] = (horarioParaEnviar || '').split(':').map(Number);
      const slotMinutos = hh * 60 + (mm || 0);
      const diffMinutos = slotMinutos - agoraMinutos;
      if (diffMinutos >= 0 && diffMinutos < 7) {
        // Modal premium centralizado, não bloqueante — a pessoa lê e fecha
        // quando quiser, sem risco de a mensagem sumir sozinha junto com
        // o bottom-sheet de edição (que fecha em 700ms após salvar).
        showProximityModal();
        // Não bloqueia — só avisa, salva normalmente
      }

      btn.disabled = true;
      const originalText = btn.textContent;
      btn.textContent = 'Salvando...';

      try {
        const res = await fetch(API + '/api/settings/schedule/' + dayOfWeek, {
          method: 'PUT',
          headers: {
            'Authorization': 'Bearer ' + SESSION.token,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            subAccountId: _activeSubAccount.id,
            horario: horarioParaEnviar,
            category: formData.category,
            price_min: formData.price_min,
            price_max: formData.price_max,
            commission_min: formData.commission_min,
            videos: formData.videos,
            active: formData.active
          })
        });
        const data = await res.json();
        if (!res.ok) {
          const msg = data.error || 'Erro ao salvar';
          if (/openrouter/i.test(msg)) {
            openOpenRouterLimitModal();
            btn.disabled = false;
            btn.textContent = originalText;
            return false;
          }
          throw new Error(msg);
        }

        window.__SETTINGS_SCHEDULE = data.schedule;
        showStatus(statusEl, 'Salvo com sucesso!', 'ok');
        document.getElementById('calDayCardWrap').innerHTML = renderCalDayCard(dayOfWeek);
        document.getElementById('calSummaryScroll').innerHTML = data.schedule.map(d => renderCalSummaryCard(d)).join('');
        setTimeout(() => closeDaySheet(), 700);
        return true;
      } catch(e) {
        showStatus(statusEl, '' + e.message, 'err');
        return false;
      } finally {
        btn.disabled = false;
        btn.textContent = originalText;
      }
    }

    function showProximityModal() {
      document.getElementById('proximityModalOverlay').classList.add('open');
    }
    function closeProximityModal() {
      document.getElementById('proximityModalOverlay').classList.remove('open');
    }

    async function saveScheduleSlot(dayOfWeek, horario) {
      const st = document.getElementById('sheet-status-' + horario);
      const btn = document.querySelector('#daySheetContent .sheet-btn-row .btn:last-child');
      const formData = _readSlotForm(horario, false);
      await _submitSlot(dayOfWeek, horario, horario, formData, st, btn);
    }

    async function saveNewSlot(dayOfWeek) {
      const st = document.getElementById('sheet-status-__new__');
      const btn = document.querySelector('#daySheetContent .sheet-btn-row .btn:last-child');
      const formData = _readSlotForm('__new__', true);
      if (!formData.horario) {
        showStatus(st, 'Escolha um horário.', 'err');
        return;
      }
      await _submitSlot(dayOfWeek, formData.horario, formData.horario, formData, st, btn);
    }

    async function resetScheduleSlot(dayOfWeek, horario) {
      if (!_activeSubAccount) return;
      if (!confirm('Restaurar este horário para o padrão? A edição será perdida.')) return;
      try {
        const res = await fetch(API + '/api/settings/schedule/' + dayOfWeek + '/reset', {
          method: 'POST',
          headers: {
            'Authorization': 'Bearer ' + SESSION.token,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ subAccountId: _activeSubAccount.id, horario })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao restaurar');

        window.__SETTINGS_SCHEDULE = data.schedule;
        document.getElementById('calDayCardWrap').innerHTML = renderCalDayCard(dayOfWeek);
        document.getElementById('calSummaryScroll').innerHTML = data.schedule.map(d => renderCalSummaryCard(d)).join('');
        closeDaySheet();
      } catch(e) {
        alert('Erro ao restaurar: ' + e.message);
      }
    }

    // Excluir um horário EXTRA (criado pelo afiliado, fora dos horários
    // padrão globais). Usa o MESMO endpoint de reset — o backend já apaga
    // a linha, e como esse horário não faz parte da lista padrão, ele some
    // da lista de vez (não vira um "default virtual" como aconteceria com
    // um horário padrão). Só o texto/confirmação são diferentes, para
    // deixar claro que a ação é definitiva.
    async function excluirHorarioExtra(dayOfWeek, horario) {
      if (!_activeSubAccount) return;
      if (!confirm('Excluir este horário definitivamente? Ele vai sumir do calendário.')) return;
      try {
        const res = await fetch(API + '/api/settings/schedule/' + dayOfWeek + '/reset', {
          method: 'POST',
          headers: {
            'Authorization': 'Bearer ' + SESSION.token,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ subAccountId: _activeSubAccount.id, horario })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao excluir');

        window.__SETTINGS_SCHEDULE = data.schedule;
        document.getElementById('calDayCardWrap').innerHTML = renderCalDayCard(dayOfWeek);
        document.getElementById('calSummaryScroll').innerHTML = data.schedule.map(d => renderCalSummaryCard(d)).join('');
        closeDaySheet();
      } catch(e) {
        alert('Erro ao excluir: ' + e.message);
      }
    }

    // ===== TELA: EDITAR COM IA =====
    function showAiEditScreen() {
      hideAllCards();
      document.getElementById('pageSubtitle').style.display = 'block';
      document.getElementById('pageSubtitle').textContent = 'Editar com IA';
      document.getElementById('aiEditSection').style.display = 'block';
      document.getElementById('bottomNav').style.display = 'flex';
      document.getElementById('headerActions').style.display = 'flex';
      setActiveNav(null);
      renderAiProductList();
    }

    async function ensureSubAccountId() {
      if (_currentSubAccountId) return _currentSubAccountId;
      const res = await fetch(API + '/api/subaccounts', {
        headers: { 'Authorization': 'Bearer ' + SESSION.token }
      });
      const data = await res.json();
      const subs = data.subAccounts || [];
      if (!subs.length) throw new Error('Nenhuma sub-conta encontrada');
      _currentSubAccountId = subs[0].id;
      return _currentSubAccountId;
    }

    async function renderAiProductList() {
      const content = document.getElementById('aiEditContent');
      content.innerHTML = '<div class="loading">Carregando produtos do dia...</div>';

      if (!SESSION) {
        content.innerHTML = '<div class="status err" style="display:block;">Faça login para continuar.</div>';
        return;
      }

      try {
        const subAccountId = await ensureSubAccountId();
        const res = await fetch(API + '/api/products?subAccountId=' + subAccountId, {
          headers: { 'Authorization': 'Bearer ' + SESSION.token }
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao buscar produtos');

        const products = Array.isArray(data) ? data : (data.products || []);

        if (!products.length) {
          content.innerHTML = `
            <div style="text-align:center;padding:32px 20px;">
              <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.15)" stroke-width="1.5" style="margin-bottom:16px;"><rect x="2" y="3" width="20" height="14" rx="2"/><path d="m8 21 4-4 4 4M12 17v4"/></svg>
              <div style="font-size:16px;font-weight:700;color:rgba(255,255,255,0.5);margin-bottom:8px;">Nenhum produto selecionado hoje</div>
              <div style="font-size:13px;color:rgba(255,255,255,0.25);margin-bottom:24px;line-height:1.5;">A seleção automática roda diariamente.<br>Você pode buscar um produto agora.</div>
              <button class="btn" onclick="showSearchNowScreen()" style="margin:0 auto;">🔍 Buscar produto agora</button>
            </div>
          `;
          return;
        }

        content.innerHTML = `
          <div class="field-label" style="margin-top:0;">Escolha um produto para gerar/editar o conteúdo:</div>
          ${products.map(p => {
            const safeName = escapeHtml(p.name).replace(/'/g, "\\'");
            const safeImg  = (p.image_url || '').replace(/'/g, "\\'");
            const safePrice = escapeHtml(String(p.price || ''));
            const safeScore = parseFloat(p.score || 0).toFixed(1);
            return `
            <div style="background:#151515;border:1px solid rgba(255,255,255,0.08);border-radius:18px;padding:12px 14px;display:flex;gap:12px;align-items:center;margin-bottom:10px;">
              ${p.image_url ? `<img src="${p.image_url}" style="width:52px;height:52px;object-fit:cover;border-radius:12px;flex-shrink:0;cursor:pointer;" onclick="selectProductForAi(${p.id}, '${safeName}')">` : ''}
              <div style="flex:1;min-width:0;cursor:pointer;" onclick="selectProductForAi(${p.id}, '${safeName}')">
                <div style="font-weight:600;font-size:0.95rem;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(p.name)}</div>
                <div style="font-size:0.80rem;color:#8B8B8B;margin-top:3px;">R$ ${safePrice} &nbsp;·&nbsp; Score ${safeScore}</div>
              </div>
              <button
                onclick="openVideoCreatorFromProduct({id:${p.id},name:'${safeName}',image_url:'${safeImg}',price:'${safePrice}',score:${safeScore}})"
                style="flex-shrink:0;background:rgba(255,32,32,0.12);border:1px solid rgba(255,40,40,0.45);border-radius:12px;color:#FF2020;font-size:11px;font-weight:700;padding:8px 12px;cursor:pointer;letter-spacing:0.3px;white-space:nowrap;box-shadow:0 0 10px rgba(255,32,32,0.15);">
                + Vídeo
              </button>
            </div>`;
          }).join('')}
        `;
      } catch(e) {
        content.innerHTML = '<div class="status err" style="display:block;"> ' + escapeHtml(e.message) + '</div>';
      }
    }

    async function selectProductForAi(productId, productName) {
      const content = document.getElementById('aiEditContent');
      content.innerHTML = `<div class="loading">Gerando conteúdo com IA para "${escapeHtml(productName)}"... (pode levar alguns segundos)</div>`;

      try {
        const subAccountId = await ensureSubAccountId();
        const res = await fetch(API + '/api/ai/generate', {
          method: 'POST',
          headers: {
            'Authorization': 'Bearer ' + SESSION.token,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ productId, subAccountId })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao gerar conteúdo');

        renderAiContentEditor(data.content);
      } catch(e) {
        content.innerHTML = '<div class="status err" style="display:block;"> ' + escapeHtml(e.message) + '</div>' +
          '<button class="btn btn-outline" onclick="renderAiProductList()" style="margin-top:12px;">← Escolher outro produto</button>';
      }
    }

    function renderAiContentEditor(item) {
      const content = document.getElementById('aiEditContent');
      const fallbackNotice = item.ownKeyFailed
        ? '<div class="status err" style="display:block;margin-bottom:14px;">Sua chave OpenRouter própria falhou nesta geração. Usamos a IA global do sistema para não travar. Confira sua chave em Ajustes de IA.</div>'
        : '';
      content.innerHTML = `
        <button class="btn btn-outline" onclick="renderAiProductList()" style="margin-bottom:16px;">← Escolher outro produto</button>
        ${fallbackNotice}
        <div class="field-label" style="margin-top:0;">Título</div>
        <input type="text" id="ai-title" value="${escapeHtml(item.title || '')}" maxlength="80" oninput="generateUnifiedText()">

        <div class="field-label">Descrição</div>
        <textarea id="ai-description" style="width:100%;min-height:90px;background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:12px;color:#fff;font-size: 0.98rem;" oninput="generateUnifiedText()">${escapeHtml(item.description || '')}</textarea>

        <div class="field-label">Legenda</div>
        <input type="text" id="ai-caption" value="${escapeHtml(item.caption || '')}" oninput="generateUnifiedText()">

        <div class="field-label">Hashtags</div>
        <input type="text" id="ai-hashtags" value="${escapeHtml(item.hashtags || '')}" oninput="generateUnifiedText()">

        <div class="field-label">Narração</div>
        <textarea id="ai-narration" style="width:100%;min-height:70px;background:var(--surface-2);border:1px solid var(--border);border-radius:10px;padding:12px;color:#fff;font-size: 0.98rem;">${escapeHtml(item.narration || '')}</textarea>

        <button class="btn btn-secondary" style="margin-top:14px;" onclick="saveAiContent(${item.id})"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:-3px;margin-right:6px"><path d="M5 3h11l3 3v15H5V3Z"/><path d="M8 3v6h8V3M8 21v-7h8v7"/></svg>Salvar alterações</button>
        <div class="status" id="ai-save-status"></div>

        <div class="field-label" style="margin-top:22px;border-top:1px solid var(--border);padding-top:16px;">Texto unificado</div>
        <textarea id="ai-unified" readonly style="width:100%;min-height:120px;background:#141414;border:1px solid var(--border);border-radius:10px;padding:12px;color:#fff;font-size: 0.98rem;"></textarea>
        <button class="btn btn-secondary" style="margin-top:10px;" onclick="copyUnifiedText()">Copiar tudo</button>
        <div class="status" id="ai-copy-status"></div>

        <div class="field-label" style="margin-top:22px;border-top:1px solid var(--border);padding-top:16px;">Vídeo e Capa</div>
        <div style="font-size: 0.88rem;color:#999;margin-bottom:10px;">Já fez o vídeo no YouTube Create? Empacota aqui, envia o vídeo e escolhe a capa antes de publicar.</div>
        <button class="btn btn-outline" onclick="createPackageForContent(${item.id})">Empacotar (vídeo + capa)</button>
        <div class="status" id="ai-package-status"></div>
        <div id="ai-packaging-area"></div>
      `;
      generateUnifiedText();
    }

    async function saveAiContent(contentId) {
      const st = document.getElementById('ai-save-status');
      const btn = document.querySelector('#aiEditContent .btn-secondary');
      btn.disabled = true;
      const originalText = btn.textContent;
      btn.textContent = 'Salvando...';

      try {
        const res = await fetch(API + '/api/ai/' + contentId, {
          method: 'PATCH',
          headers: {
            'Authorization': 'Bearer ' + SESSION.token,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            title: document.getElementById('ai-title').value,
            description: document.getElementById('ai-description').value,
            caption: document.getElementById('ai-caption').value,
            hashtags: document.getElementById('ai-hashtags').value,
            narration: document.getElementById('ai-narration').value,
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao salvar');
        showStatus(st, 'Salvo com sucesso!', 'ok');
      } catch(e) {
        showStatus(st, '' + e.message, 'err');
      } finally {
        btn.disabled = false;
        btn.textContent = originalText;
      }
    }

    function stripPrice(text) {
      return (text || '')
        .replace(/R\$\s?\d{1,3}(\.\d{3})*(,\d{2})?/g, '')
        .replace(/\s{2,}/g, ' ')
        .replace(/\s+([.,!?])/g, '$1')
        .trim();
    }

    function generateUnifiedText() {
      const title = (document.getElementById('ai-title')?.value || '').trim();
      const description = stripPrice(document.getElementById('ai-description')?.value);
      const caption = stripPrice(document.getElementById('ai-caption')?.value);
      const hashtagsRaw = document.getElementById('ai-hashtags')?.value || '';

      const topHashtags = hashtagsRaw
        .split(/\s+/)
        .filter(t => t.startsWith('#'))
        .slice(0, 5)
        .join(' ');

      const parts = [title, description, caption, topHashtags].filter(Boolean);
      const unified = parts.join('\n\n');

      const unifiedEl = document.getElementById('ai-unified');
      if (unifiedEl) unifiedEl.value = unified;
    }

    function copyUnifiedText() {
      const el = document.getElementById('ai-unified');
      const st = document.getElementById('ai-copy-status');
      el.select();
      el.setSelectionRange(0, 999999);
      try {
        navigator.clipboard.writeText(el.value).then(() => {
          showStatus(st, 'Copiado!', 'ok');
        }).catch(() => {
          document.execCommand('copy');
          showStatus(st, 'Copiado!', 'ok');
        });
      } catch(e) {
        document.execCommand('copy');
        showStatus(st, 'Copiado!', 'ok');
      }
    }

    // ===== EMPACOTAMENTO MANUAL: vídeo + capa =====
    async function createPackageForContent(contentId) {
      const st = document.getElementById('ai-package-status');
      showStatus(st, 'Criando pacote...', 'info');
      try {
        const res = await fetch(API + '/api/packaging/create', {
          method: 'POST',
          headers: {
            'Authorization': 'Bearer ' + SESSION.token,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ contentId })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao criar pacote');
        showStatus(st, 'Pacote criado! Envie o vídeo abaixo.', 'ok');
        renderPackagingArea(data.videoId);
      } catch(e) {
        showStatus(st, '' + e.message, 'err');
      }
    }

    function renderPackagingArea(videoId) {
      const area = document.getElementById('ai-packaging-area');
      area.innerHTML = `
        <div class="field-label">Envie o vídeo (MP4)</div>
        <input type="file" id="ai-video-file" accept="video/mp4" style="color:#fff;margin-bottom:10px;">
        <button class="btn btn-outline" onclick="uploadAiVideo(${videoId})">Enviar vídeo</button>
        <div id="ai-video-preview-area"></div>
      `;
    }

    async function uploadAiVideo(videoId) {
      const fileInput = document.getElementById('ai-video-file');
      const st = document.getElementById('ai-package-status');
      if (!fileInput.files || !fileInput.files.length) {
        showStatus(st, 'Selecione um vídeo MP4 primeiro.', 'err');
        return;
      }
      const file = fileInput.files[0];
      showStatus(st, 'Enviando vídeo, aguarde...', 'info');

      try {
        const formData = new FormData();
        formData.append('video', file);
        const res = await fetch(API + '/api/video/' + videoId + '/upload', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + SESSION.token },
          body: formData
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao enviar vídeo');
        showStatus(st, 'Vídeo enviado! Escolha o frame de capa abaixo.', 'ok');
        renderVideoPreviewForCapture(videoId, data.fileUrl);
      } catch(e) {
        showStatus(st, '' + e.message, 'err');
      }
    }

    function renderVideoPreviewForCapture(videoId, fileUrl) {
      const area = document.getElementById('ai-video-preview-area');
      area.innerHTML = `
        <video id="ai-video-preview" src="${fileUrl}" controls playsinline style="width:100%;border-radius:10px;margin-top:12px;background:#000;"></video>
        <div style="font-size: 0.83rem;color:#999;margin-top:6px;">Pause no momento que quiser usar como capa e toque no botão abaixo.</div>
        <button class="btn btn-outline" style="margin-top:8px;" onclick="captureThumbnailFrame(${videoId})"> Capturar capa neste momento</button>
        <canvas id="ai-thumb-canvas" style="display:none;"></canvas>
        <div>
          <div class="field-label" style="margin-top:10px;">Capa escolhida:</div>
          <img id="ai-thumb-preview" style="display:none;max-width:160px;border-radius:8px;border:2px solid var(--red);">
        </div>
      `;
    }

    function captureThumbnailFrame(videoId) {
      const video = document.getElementById('ai-video-preview');
      const canvas = document.getElementById('ai-thumb-canvas');
      if (!video || !video.videoWidth) {
        const st = document.getElementById('ai-package-status');
        showStatus(st, 'Aguarde o vídeo carregar antes de capturar.', 'err');
        return;
      }
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(blob => {
        uploadThumbnailBlob(videoId, blob);
      }, 'image/jpeg', 0.9);
    }

    async function uploadThumbnailBlob(videoId, blob) {
      const st = document.getElementById('ai-package-status');
      showStatus(st, 'Enviando capa...', 'info');
      try {
        const formData = new FormData();
        formData.append('thumbnail', blob, 'capa.jpg');
        const res = await fetch(API + '/api/video/' + videoId + '/thumbnail', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + SESSION.token },
          body: formData
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao salvar capa');

        const preview = document.getElementById('ai-thumb-preview');
        preview.src = URL.createObjectURL(blob);
        preview.style.display = 'block';
        showStatus(st, 'Capa salva com sucesso!', 'ok');
      } catch(e) {
        showStatus(st, '' + e.message, 'err');
      }
    }

    // ═══════════════════════════════════════════════
    // ASSISTENTE DE NOTIFICAÇÕES (instalar app → avisos → ntfy → teste)
    // ═══════════════════════════════════════════════
    const PW_STEPS = ['Aparelho', 'Avisos', 'Instalar ntfy', 'Conectar ntfy', 'Teste'];
    const PW_LINKS = {
      android: 'https://play.google.com/store/apps/details?id=io.heckel.ntfy',
      ios: 'https://apps.apple.com/app/ntfy/id1625396347'
    };
    let _pwDeferredInstall = null;
    let _pw = { step: 0, waiting: null, topic: null, server: null, test: null, msg: '' };

    window.addEventListener('beforeinstallprompt', function(e) { e.preventDefault(); _pwDeferredInstall = e; if (document.getElementById('pwOverlay')) _pwRender(); });
    window.addEventListener('appinstalled', function() { _pwDeferredInstall = null; });

    function _pwIsIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
    function _pwIsAndroid() { return /android/i.test(navigator.userAgent); }
    function _pwStandalone() { return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true; }
    function _pwKey() { const id = SESSION ? (SESSION.affiliate ? SESSION.affiliate.id : SESSION.id) : 'x'; return 'wa_push_wizard_' + id; }
    function _pwState() { try { return JSON.parse(localStorage.getItem(_pwKey()) || '{}'); } catch (e) { return {}; } }
    function _pwSave(p) { try { localStorage.setItem(_pwKey(), JSON.stringify(Object.assign(_pwState(), p))); } catch (e) {} }
    function _pwAuth() { return { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + SESSION.token }; }

    async function _pwSubscribe() {
      if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
        throw new Error('NOSUPPORT');
      }
      const keyData = await (await fetch(API + '/api/push/vapid-key')).json();
      const reg = await navigator.serviceWorker.ready;
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') throw new Error('PERM_' + perm);
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8Array(keyData.publicKey) });
      const res = await fetch(API + '/api/push/subscribe', { method: 'POST', headers: _pwAuth(), body: JSON.stringify({ subscription: sub.toJSON() }) });
      if (!res.ok) { const d = await res.json().catch(function() { return {}; }); throw new Error(d.error || 'Erro ao salvar a inscrição'); }
    }

    // Já está inscrito neste aparelho? Se sim, reenvia a inscrição ao servidor (conserta "ativado mas não salvo")
    async function _pwPushDone() {
      try {
        if (!('PushManager' in window) || Notification.permission !== 'granted') return false;
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (!sub) return false;
        await fetch(API + '/api/push/subscribe', { method: 'POST', headers: _pwAuth(), body: JSON.stringify({ subscription: sub.toJSON() }) });
        return true;
      } catch (e) { return false; }
    }

    async function _pwLoadTopic() {
      if (_pw.topic) return true;
      try {
        const res = await fetch(API + '/api/push/ntfy-topic', { headers: _pwAuth() });
        const d = await res.json();
        if (!res.ok || !d.topic) throw new Error(d.error || 'Erro');
        _pw.topic = d.topic; _pw.server = d.server || 'ntfy.sh';
        return true;
      } catch (e) { return false; }
    }

    function _pwInjectStyle() {
      if (document.getElementById('pwStyle')) return;
      const st = document.createElement('style');
      st.id = 'pwStyle';
      st.textContent =
        '#pwOverlay{position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.93);overflow-y:auto;padding:calc(env(safe-area-inset-top,0px) + 16px) 16px calc(env(safe-area-inset-bottom,0px) + 16px);}' +
        '#pwOverlay .pw-card{max-width:440px;margin:0 auto;}' +
        '#pwOverlay .pw-top{display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;}' +
        '#pwOverlay .pw-title{font-weight:800;font-size:1.05rem;color:#fff;}' +
        '#pwOverlay .pw-x{background:none;border:none;color:rgba(255,255,255,.5);font-size:26px;line-height:1;padding:4px 8px;cursor:pointer;}' +
        '#pwOverlay .pw-dots{display:flex;gap:6px;margin-bottom:20px;}' +
        '#pwOverlay .pw-dot{flex:1;height:5px;border-radius:3px;background:rgba(255,255,255,.1);}' +
        '#pwOverlay .pw-dot.done{background:#4caf50;}#pwOverlay .pw-dot.active{background:#ff1f1f;}' +
        '#pwOverlay .pw-step{font-size:12px;color:rgba(255,255,255,.4);margin-bottom:6px;text-transform:uppercase;letter-spacing:.5px;}' +
        '#pwOverlay h2{font-size:1.35rem;color:#fff;margin:0 0 10px;}' +
        '#pwOverlay p,#pwOverlay li{font-size:.98rem;color:rgba(255,255,255,.72);line-height:1.5;}' +
        '#pwOverlay ol{padding-left:20px;margin:8px 0 14px;}' +
        '#pwOverlay .pw-btn{display:block;width:100%;padding:15px;border-radius:12px;border:none;background:#ff1f1f;color:#fff;font-weight:700;font-size:1rem;margin-top:12px;cursor:pointer;text-align:center;text-decoration:none;box-sizing:border-box;}' +
        '#pwOverlay .pw-btn.sec{background:rgba(255,255,255,.08);color:#fff;font-weight:600;}' +
        '#pwOverlay .pw-btn:disabled{opacity:.5;}' +
        '#pwOverlay .pw-box{background:rgba(255,255,255,.06);border-radius:10px;padding:12px;font-size:.9rem;color:#fff;word-break:break-all;margin:10px 0;}' +
        '#pwOverlay .pw-ok{color:#4caf50;}#pwOverlay .pw-bad{color:#f44336;}#pwOverlay .pw-warn{color:#ffb74d;}';
      document.head.appendChild(st);
    }

    async function openPushWizard(force) {
      if (!SESSION) return;
      _pwInjectStyle();
      let ov = document.getElementById('pwOverlay');
      if (!ov) { ov = document.createElement('div'); ov.id = 'pwOverlay'; document.body.appendChild(ov); }
      const stt = _pwState();
      _pw.waiting = null; _pw.test = null; _pw.msg = '';
      // Aberto pelo botão (force): refaz tudo, sem pular instalar/conectar o ntfy (ex.: ntfy reinstalado ou celular novo)
      _pw.redo = !!force;
      _pw.step = force ? 0 : (stt.step || 0);
      _pwRender();
      await _pwAutoSkip();
      _pwRender();
    }

    // Pula o que já está pronto
    async function _pwAutoSkip() {
      const stt = _pwState();
      for (let guard = 0; guard < 6; guard++) {
        if (_pw.step === 0 && (_pwStandalone() || stt.skipInstall)) { _pw.step = 1; continue; }
        if (_pw.step === 1 && (await _pwPushDone() || stt.skipPush)) { _pw.step = 2; continue; }
        if (_pw.step === 2 && stt.ntfyInstalled && !_pw.redo) { _pw.step = 3; continue; }
        if (_pw.step === 3 && stt.ntfyConnected && !_pw.redo) { _pw.step = 4; continue; }
        break;
      }
      _pwSave({ step: _pw.step });
    }

    function _pwGo(n) { _pw.step = n; _pw.msg = ''; _pw.waiting = null; _pwSave({ step: n }); _pwRender(); }
    function _pwClose(dismiss) {
      if (dismiss) _pwSave({ dismissedAt: Date.now() });
      const ov = document.getElementById('pwOverlay'); if (ov) ov.remove();
    }

    function _pwRender() {
      const ov = document.getElementById('pwOverlay'); if (!ov) return;
      const s = _pw.step, ios = _pwIsIOS(), android = _pwIsAndroid();
      let body = '';
      const btn = function(label, fn, sec, dis) { return '<button class="pw-btn' + (sec ? ' sec' : '') + '"' + (dis ? ' disabled' : '') + ' onclick="' + fn + '">' + label + '</button>'; };
      const msg = _pw.msg ? '<p class="' + (_pw.msgClass || '') + '">' + _pw.msg + '</p>' : '';

      if (s === 0) {
        body = '<h2>Instale o Afilia no celular</h2>';
        if (ios) {
          body += '<p>No iPhone, os avisos só funcionam com o Afilia na tela de início:</p><ol><li>Toque em <b>Compartilhar</b> (quadrado com seta, embaixo no Safari)</li><li>Escolha <b>Adicionar à Tela de Início</b></li><li>Feche o Safari e <b>abra o Afilia pelo ícone</b>. O assistente continua daqui.</li></ol>' +
                  btn('Pular (usar só o ntfy)', '_pwSkip(\'skipInstall\')', true);
        } else if (_pwDeferredInstall) {
          body += '<p>Instalando, o Afilia abre como um app e recebe os avisos com mais confiança.</p>' + btn('Instalar o Afilia', '_pwInstall()') + btn('Agora não, continuar', '_pwSkip(\'skipInstall\')', true);
        } else {
          body += '<p>' + (android ? 'No Chrome, toque no menu <b>⋮</b> e escolha <b>Instalar app</b> (ou Adicionar à tela inicial).' : 'No navegador, use a opção Instalar app / Adicionar à tela inicial.') + ' Se já instalou, abra pelo ícone.</p>' + btn('Continuar', '_pwSkip(\'skipInstall\')');
        }
      } else if (s === 1) {
        body = '<h2>Ative os avisos</h2><p>Um toque pede a permissão e liga os avisos neste aparelho.</p>' + msg;
        if (!('PushManager' in window)) {
          body += '<p class="pw-warn">Este navegador não aceita avisos do site' + (ios ? ' (no iPhone, só pelo ícone na tela de início)' : '') + '. Você ainda pode receber pelo ntfy.</p>' + btn('Continuar só com ntfy', '_pwSkip(\'skipPush\')');
        } else if (Notification.permission === 'denied') {
          body += '<p class="pw-bad">As notificações estão bloqueadas.</p><ol><li>' + (ios ? 'Abra <b>Ajustes → Notificações → Afilia</b> e permita' : 'Toque no cadeado ao lado do endereço (ou segure o ícone do app) → <b>Permissões → Notificações → Permitir</b>') + '</li><li>Volte aqui e toque em tentar de novo</li></ol>' + btn('Tentar de novo', '_pwDoPush()') + btn('Pular por enquanto', '_pwSkip(\'skipPush\')', true);
        } else {
          body += btn('Ativar avisos', '_pwDoPush()') + btn('Pular (usar só o ntfy)', '_pwSkip(\'skipPush\')', true);
        }
      } else if (s === 2) {
        body = '<h2>Instale o ntfy</h2><p>O ntfy é um app gratuito que entrega os avisos mesmo com o Afilia fechado. Instale e <b>volte aqui</b>: o assistente avança sozinho.</p>';
        if (ios || !android) body += btn('Abrir na App Store', '_pwStore(\'ios\')');
        if (android || !ios) body += btn('Abrir na Play Store', '_pwStore(\'android\')');
        body += btn('Já tenho o ntfy instalado', '_pwNtfyInstalled()', true);
      } else if (s === 3) {
        body = '<h2>Conecte o ntfy</h2>';
        if (!_pw.topic) {
          body += '<p>Preparando seu tópico...</p>' + msg;
          _pwLoadTopic().then(function(ok) { if (!ok) { _pw.msg = 'Não consegui buscar seu tópico agora. Verifique a internet e tente de novo.'; _pw.msgClass = 'pw-bad'; } _pwRender(); });
        } else {
          body += '<p>Toque abaixo: o ntfy abre já inscrito no seu tópico, sem copiar nada.</p>' + btn('Abrir no ntfy', '_pwOpenNtfy()') + msg +
                  '<p style="font-size:.85rem;">Se preferir, copie o tópico e cole no ntfy (botão +):</p><div class="pw-box">' + _pw.topic + '</div>' + btn('Copiar tópico', '_pwCopyTopic()', true) + btn('Já conectei', '_pwNtfyConnected()', true) + btn('Voltar e instalar o ntfy', '_pwGo(2)', true);
        }
      } else if (s === 4) {
        body = '<h2>Teste</h2><p>Vamos mandar um aviso de teste pelos dois caminhos.</p>';
        const t = _pw.test;
        if (t) {
          const v = t.vapid.subscriptions === 0 ? '<span class="pw-bad">sem inscrição neste aparelho</span>' : (t.vapid.sent ? '<span class="pw-ok">enviado</span>' : '<span class="pw-bad">falhou ao enviar</span>');
          const n = !t.ntfy.configured ? '<span class="pw-bad">sem tópico</span>' : (t.ntfy.sent ? '<span class="pw-ok">enviado</span>' : '<span class="pw-bad">falhou ao enviar</span>' + (t.ntfy.error ? '<br><span style="font-size:.8rem;opacity:.8;">' + String(t.ntfy.error).replace(/[<>&]/g, '') + '</span>' : ''));
          body += '<div class="pw-box">Navegador: ' + v + '<br>ntfy: ' + n + '</div>' + msg;
          if (t.ntfy.quota) body += '<p class="pw-warn">O canal ntfy está no limite de hoje e volta depois. Os avisos do navegador continuam funcionando.</p>';
          if (_pw.notArrived) {
            const tips = [];
            if (t.vapid.subscriptions === 0) tips.push('Navegador: volte ao passo de avisos e ative de novo.');
            else tips.push(ios ? 'Navegador: em <b>Ajustes → Notificações → Afilia</b>, permita, e desligue o modo Foco.' : 'Navegador: em <b>Configurações → Apps → Chrome (ou Afilia) → Notificações</b> permita, e em <b>Bateria</b> deixe sem restrição.');
            tips.push('ntfy: abra o app e confira se o tópico aparece na lista. No Android, deixe a bateria do ntfy sem restrição.');
            body += '<p class="pw-warn">Dicas:</p><ol><li>' + tips.join('</li><li>') + '</li></ol>' + btn('Enviar de novo', '_pwSendTest()') + btn('Voltar ao passo de avisos', '_pwGo(1)', true);
          } else {
            body += '<p>Chegou alguma notificação?</p>' + btn('Chegou ✅', '_pwFinish()') + btn('Não chegou', '_pwNotArrived()', true);
          }
        } else {
          body += msg + btn('Enviar aviso de teste', '_pwSendTest()');
        }
      } else {
        body = '<h2>Tudo pronto! 🎉</h2><p>Quando seu prompt ou vídeo ficar pronto, você será avisado.</p>' + btn('Criar anúncio', '_pwFinishGo()') + btn('Fechar', '_pwClose(false)', true);
      }

      const dots = PW_STEPS.map(function(_, i) { return '<div class="pw-dot' + (i < s ? ' done' : (i === s ? ' active' : '')) + '"></div>'; }).join('');
      ov.innerHTML = '<div class="pw-card"><div class="pw-top"><span class="pw-title">Notificações</span><button class="pw-x" onclick="_pwClose(true)" aria-label="Fechar">×</button></div>' +
        '<div class="pw-dots">' + dots + '</div>' + (s < 5 ? '<div class="pw-step">Passo ' + (s + 1) + ' de ' + PW_STEPS.length + ' · ' + PW_STEPS[s] + '</div>' : '') + body + '</div>';
    }

    function _pwSkip(flag) { const o = {}; o[flag] = true; _pwSave(o); _pwGo(_pw.step + 1); _pwAutoSkip().then(_pwRender); }
    async function _pwInstall() {
      if (!_pwDeferredInstall) return;
      _pwDeferredInstall.prompt();
      const r = await _pwDeferredInstall.userChoice; _pwDeferredInstall = null;
      if (r && r.outcome === 'accepted') { _pwSave({ skipInstall: true }); _pwGo(1); } else { _pwRender(); }
    }
    async function _pwDoPush() {
      _pw.msg = 'Ativando...'; _pw.msgClass = ''; _pwRender();
      try { await _pwSubscribe(); _pwGo(2); await _pwAutoSkip(); _pwRender(); }
      catch (e) {
        if (e.message === 'NOSUPPORT') _pw.msg = 'Este navegador não aceita avisos.';
        else if (e.message === 'PERM_denied') _pw.msg = 'Permissão bloqueada.';
        else if (e.message.indexOf('PERM_') === 0) _pw.msg = 'Você não permitiu. Toque em Ativar avisos e escolha Permitir.';
        else _pw.msg = e.message;
        _pw.msgClass = 'pw-bad'; _pwRender();
      }
    }
    function _pwStore(kind) { _pw.waiting = 'store'; window.open(PW_LINKS[kind], '_blank'); }
    function _pwNtfyInstalled() { _pwSave({ ntfyInstalled: true }); _pwGo(3); }
    function _pwOpenNtfy() {
      _pw.waiting = 'ntfy'; _pw.openedAt = Date.now(); _pw.hidden = false;
      const a = document.createElement('a'); a.href = 'ntfy://' + _pw.server + '/' + _pw.topic; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function() {
        if (_pw.waiting === 'ntfy' && !_pw.hidden && document.visibilityState === 'visible') {
          _pw.waiting = null;
          _pw.msg = 'Parece que o ntfy não abriu. Instale o ntfy e tente de novo, ou copie o tópico abaixo.'; _pw.msgClass = 'pw-warn'; _pwRender();
        }
      }, 2200);
    }
    function _pwNtfyConnected() { _pwSave({ ntfyConnected: true }); _pwGo(4); }
    function _pwCopyTopic() {
      const done = function() { _pw.msg = 'Tópico copiado!'; _pw.msgClass = 'pw-ok'; _pwRender(); };
      if (navigator.clipboard) navigator.clipboard.writeText(_pw.topic).then(done, done); else done();
    }
    async function _pwSendTest() {
      _pw.msg = 'Enviando...'; _pw.msgClass = ''; _pw.notArrived = false; _pwRender();
      try {
        const res = await fetch(API + '/api/push/test', { method: 'POST', headers: _pwAuth() });
        const d = await res.json();
        if (!res.ok) throw new Error(d.error || 'Erro ao enviar o teste');
        _pw.test = d; _pw.msg = '';
      } catch (e) { _pw.test = null; _pw.msg = e.message; _pw.msgClass = 'pw-bad'; }
      _pwRender();
    }
    function _pwNotArrived() { _pw.notArrived = true; _pwRender(); }
    function _pwFinish() { _pwSave({ done: true, step: 5 }); _pw.step = 5; _pwRender(); }
    function _pwFinishGo() { _pwClose(false); if (typeof showAnuncioExpressScreen === 'function') showAnuncioExpressScreen(); }

    // Voltou do app da loja / do ntfy: avança sozinho
    document.addEventListener('visibilitychange', function() {
      if (!document.getElementById('pwOverlay')) return;
      if (document.visibilityState === 'hidden') { if (_pw.waiting === 'ntfy') _pw.hidden = true; return; }
      if (_pw.waiting === 'store') { _pwSave({ ntfyInstalled: true }); _pwGo(3); }
      else if (_pw.waiting === 'ntfy' && _pw.hidden) { _pwSave({ ntfyConnected: true }); _pwGo(4); }
      else if (_pw.step === 0 && _pwStandalone()) { _pwAutoSkip().then(_pwRender); }
    });

    // Abre sozinho em aparelho novo (e a cada 3 dias se ainda não terminou)
    function _pwMaybeAutoOpen() {
      if (!SESSION || document.getElementById('pwOverlay')) return;
      const stt = _pwState();
      if (stt.done) return;
      if (stt.dismissedAt && Date.now() - stt.dismissedAt < 3 * 86400000) return;
      setTimeout(function() { if (!document.getElementById('pwOverlay')) openPushWizard(false); }, 1500);
    }

    // Tela Apps: mostra o tópico do ntfy (a caixa existia mas nunca era preenchida)
    async function loadAppsNtfyTopic() {
      const box = document.getElementById('appsNtfyTopic'), txt = document.getElementById('appsTopicText');
      if (!box || !txt || !SESSION) return;
      if (await _pwLoadTopic()) { txt.textContent = _pw.topic; box.style.display = 'block'; }
    }
    function copyAppsNtfyTopic() {
      const t = (document.getElementById('appsTopicText') || {}).textContent || '';
      if (t && navigator.clipboard) navigator.clipboard.writeText(t);
    }

    async function checkPushStatus() {
      const dot  = document.getElementById('pushDot');
      const text = document.getElementById('pushText');
      const btn  = document.getElementById('pushBtn');
      if (!('PushManager' in window)) {
        dot.className = 'dot red';
        text.textContent = 'Push não suportado — instale como app';
        btn.style.display = 'none';
        return;
      }
      const perm = Notification.permission;
      if (perm === 'granted') {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
          dot.className = 'dot green';
          text.textContent = 'Notificações ativas ';
          btn.textContent = 'Reativar';
          return;
        }
      }
      if (perm === 'denied') {
        dot.className = 'dot red';
        text.textContent = 'Bloqueado — libere nas configurações';
        btn.style.display = 'none';
        return;
      }
      dot.className = 'dot yellow';
      text.textContent = 'Notificações não ativadas';
    }

    async function requestPush() {
      const btn = document.getElementById('pushBtn');
      const st  = document.getElementById('pushStatus');
      if (!SESSION) { showStatus(st, 'Faça login primeiro.', 'err'); return; }
      btn.disabled = true;
      btn.textContent = 'Ativando...';
      try {
        const keyRes = await fetch(API + '/api/push/vapid-key');
        const keyData = await keyRes.json();
        const publicKey = keyData.publicKey;

        const reg  = await navigator.serviceWorker.ready;
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') throw new Error('Permissão negada');

        const sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlB64ToUint8Array(publicKey)
        });

        const affiliateId = SESSION.affiliate ? SESSION.affiliate.id : SESSION.id;
        const token = SESSION.token;

        const saveRes = await fetch(API + '/api/push/subscribe', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': 'Bearer ' + token
          },
          body: JSON.stringify({ affiliateId, subscription: sub.toJSON() })
        });

        if (!saveRes.ok) {
          const errData = await saveRes.json();
          throw new Error(errData.error || 'Erro ao salvar');
        }

        showStatus(st, 'Notificações ativadas!', 'ok');
        checkPushStatus();
      } catch(e) {
        showStatus(st, '' + e.message, 'err');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Ativar Notificações';
      }
    }

    function showStatus(el, msg, type) {
      el.textContent = msg;
      el.className = 'status ' + type;
    }

    // ═══════════════════════════════════════════════
    // CRIADOR DE VÍDEO COM IA
    // ═══════════════════════════════════════════════

    function openVideoCreatorFromProduct(p) {
      // Abre o Criador de Vídeo pré-preenchido com dados do produto
      showVideoCreatorScreen({ direto: true });

      // Guarda o produto vinculado — necessário para, ao final, criar o
      // pacote de verdade (content + package) e liberar o upload do vídeo
      // pronto, fechando o fluxo até o push2.
      window._vcProductId = p.id || null;
      window._vcProductLink = p.affiliate_link || p.offerLink || null;

      // Preenche o prompt com nome + dados relevantes do produto
      const promptEl = document.getElementById('vc-prompt');
      const countEl  = document.getElementById('vc-prompt-count');
      if (promptEl) {
        const txt = p.name + (p.price ? ' — R$ ' + p.price : '') + (p.score ? ' — Score ' + p.score : '');
        promptEl.value = txt;
        if (countEl) countEl.textContent = txt.length + '/1500';
      }

      // Carrega imagem do produto no slot 0 do passo 2
      if (p.image_url) {
        setTimeout(async () => {
          try {
            const res  = await fetch(p.image_url);
            const blob = await res.blob();
            const file = new File([blob], 'produto.jpg', { type: blob.type || 'image/jpeg' });
            const input = document.getElementById('vc-img-input-0');
            if (input) {
              const dt = new DataTransfer();
              dt.items.add(file);
              input.files = dt.files;
              vcPreviewImg(0, input);
            }
          } catch(e) {
            console.warn('[VideoCreator] Imagem do produto não carregada:', e.message);
          }
        }, 450);
      }
    }

    function showVideoCreatorScreen(opts) {
      // Sem opções: mostra a escolha (colar link ou descrever). {direto:true}: fluxo antigo.
      if (!(opts && opts.direto)) { showVideoModeScreen(); return; }
      try {
        hideAllCards();
        const sec = document.getElementById('videoCreatorSection');
        if (sec) sec.style.display = 'block';
        const bn = document.getElementById('bottomNav');
        if (bn) bn.style.display = 'flex';
        const ha = document.getElementById('headerActions');
        if (ha) ha.style.display = 'flex';
        setActiveNav('navVideoIA');
        vcGoStep(1);
        // Limpar qualquer erro anterior
        const oldErr = document.querySelector('.vc-err-msg');
        if (oldErr) oldErr.remove();
      } catch(e) {
        console.error('[VideoCreator] Erro ao abrir:', e);
      }
    }

    function vcGoStep(n) {
      _vcCurrentStep = n;
      // Esconder todos os passos e telas
      [1,2,3].forEach(i => {
        const el = document.getElementById('vc-passo-' + i);
        if (el) el.style.display = 'none';
      });
      ['vc-step-gerando','vc-step-resultado'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
      });

      // Mostrar passo atual
      if (n <= 3) {
        const el = document.getElementById('vc-passo-' + n);
        if (el) el.style.display = 'block';
      }

      // Atualizar steps bar
      [0,1,2,3].forEach(i => {
        const dot = document.getElementById('vcs-' + i);
        if (!dot) return;
        dot.classList.remove('active','done');
        if (i + 1 < n) dot.classList.add('done');
        else if (i + 1 === n) dot.classList.add('active');
      });
    }

    function vcShowStep(step) {
      [1,2,3].forEach(i => {
        const el = document.getElementById('vc-passo-' + i);
        if (el) el.style.display = 'none';
      });
      const gerando   = document.getElementById('vc-step-gerando');
      const resultado = document.getElementById('vc-step-resultado');
      if (gerando)   gerando.style.display   = step === 'gerando'   ? 'block' : 'none';
      if (resultado) resultado.style.display = step === 'resultado' ? 'block' : 'none';
      if (step === 'gerando')   _vcCurrentStep = 'gerando';
      if (step === 'resultado') _vcCurrentStep = 'resultado';
      if (step === 'editor') vcGoStep(1);
      // Steps bar
      if (step === 'gerando') {
        [0,1,2,3].forEach(i => {
          const dot = document.getElementById('vcs-' + i);
          if (dot) { dot.classList.remove('active','done'); dot.classList.add(i < 3 ? 'done' : 'active'); }
        });
      }
    }

    function vcSelect(groupId, el) {
      document.querySelectorAll('#' + groupId + ' .vc-chip').forEach(c => c.classList.remove('active'));
      el.classList.add('active');
    }

    // ── REFINAR LEGENDA COM IA ──
    function rlGetHistorico() {
      try { return JSON.parse(localStorage.getItem('rl_historico') || '[]'); }
      catch (e) { return []; }
    }
    function rlSalvarHistorico(item) {
      const hist = rlGetHistorico();
      hist.unshift(item);
      localStorage.setItem('rl_historico', JSON.stringify(hist.slice(0, 8)));
      rlRenderHistorico();
    }
    function rlRenderHistorico() {
      const hist = rlGetHistorico();
      const wrap = document.getElementById('rl-historico-wrap');
      const list = document.getElementById('rl-historico');
      if (!hist.length) { wrap.style.display = 'none'; return; }
      wrap.style.display = 'block';
      list.innerHTML = hist.map(h => `
        <div class="ae-action" style="cursor:pointer;" onclick="rlUsarHistorico('${h.id}')">
          <div class="ae-action-icon"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/></svg></div>
          <div class="ae-action-text">
            <div class="ae-action-title">${h.ajusteLabel}</div>
            <div class="ae-action-sub">${(h.legenda || '').slice(0, 60)}${(h.legenda||'').length > 60 ? '…' : ''}</div>
          </div>
        </div>`).join('');
      window._rlHistorico = hist;
    }
    function rlUsarHistorico(id) {
      const item = (window._rlHistorico || []).find(h => h.id === id);
      if (!item) return;
      window._rlUltimoResultado = item;
      document.getElementById('rl-legenda-texto').textContent = item.legenda || '';
      document.getElementById('rl-hashtags-texto').textContent = item.hashtags || '';
      document.getElementById('rl-resultado').style.display = 'block';
    }

    async function doRefinarLegenda() {
      const texto = document.getElementById('rl-texto').value.trim();
      const statusEl = document.getElementById('rl-status');
      const btn = document.getElementById('rl-btn');
      statusEl.className = 'status';
      statusEl.style.display = 'none';

      if (!texto) {
        statusEl.className = 'status err';
        statusEl.textContent = 'Cole uma legenda antes de refinar.';
        statusEl.style.display = 'block';
        return;
      }

      const chipAtivo = document.querySelector('#rl-ajuste .vc-chip.active');
      const ajuste = chipAtivo ? chipAtivo.getAttribute('data-value') : 'mais_vendedora';
      const ajusteLabel = chipAtivo ? chipAtivo.textContent : 'Mais vendedora';
      const promptLivre = document.getElementById('rl-prompt-livre').value.trim();

      btn.disabled = true;
      btn.textContent = 'Refinando...';
      document.getElementById('rl-resultado').style.display = 'none';

      try {
        const res = await fetch(API + '/api/ai/refinar-legenda', {
          method: 'POST',
          headers: {
            'Authorization': 'Bearer ' + SESSION.token,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ texto, ajuste, prompt_livre: promptLivre || undefined })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao refinar legenda');

        const legenda = data.legenda || data.caption || '';
        const hashtags = data.hashtags || '';

        document.getElementById('rl-legenda-texto').textContent = legenda;
        document.getElementById('rl-hashtags-texto').textContent = hashtags;
        document.getElementById('rl-resultado').style.display = 'block';

        const item = { id: Date.now().toString(), ajusteLabel, legenda, hashtags };
        window._rlUltimoResultado = item;
        rlSalvarHistorico(item);

        statusEl.className = 'status ok';
        statusEl.textContent = 'Legenda refinada com sucesso!';
        statusEl.style.display = 'block';
      } catch (err) {
        statusEl.className = 'status err';
        statusEl.textContent = err.message || 'Erro ao refinar legenda.';
        statusEl.style.display = 'block';
      } finally {
        btn.disabled = false;
        btn.textContent = 'Refinar com IA';
      }
    }

    function rlCopiar(tipo) {
      const item = window._rlUltimoResultado;
      if (!item) return;
      const texto = tipo === 'hashtags' ? (item.hashtags || '') : (item.legenda || '');
      navigator.clipboard.writeText(texto).then(() => {
        const statusEl = document.getElementById('rl-status');
        statusEl.className = 'status ok';
        statusEl.textContent = tipo === 'hashtags' ? 'Hashtags copiadas!' : 'Legenda copiada!';
        statusEl.style.display = 'block';
      });
    }

    function vcPreviewImg(idx, input) {
      if (!input.files || !input.files[0]) return;
      const preview = document.getElementById('vc-img-preview-' + idx);
      const slot    = document.getElementById('vc-img-slot-' + idx);
      const plus    = document.getElementById('vc-img-plus-' + idx);
      const lbl     = document.getElementById('vc-img-lbl-' + idx);
      const url     = URL.createObjectURL(input.files[0]);
      if (preview) { preview.src = url; preview.style.display = 'block'; }
      if (plus) plus.style.display = 'none';
      if (lbl)  lbl.style.display  = 'none';
      if (slot) slot.classList.add('has-img');
    }

    function vcGetSelected(groupId) {
      const el = document.querySelector('#' + groupId + ' .vc-chip.active');
      return el ? el.textContent.trim() : '';
    }

    // Converte File para base64
    function vcFileToBase64(file) {
      return new Promise((res, rej) => {
        const reader = new FileReader();
        reader.onload  = () => res(reader.result.split(',')[1]);
        reader.onerror = rej;
        reader.readAsDataURL(file);
      });
    }

    async function vcGerarVideo() {
      const prompt = (document.getElementById('vc-prompt').value || '').trim();
      if (!prompt) {
        alert('Digite um prompt para descrever seu vídeo.');
        return;
      }

      // Coletar opções
      const formato  = vcGetSelected('vc-formato');
      const duracao  = vcGetSelected('vc-duracao');
      const estilo   = vcGetSelected('vc-estilo');
      const narrador = vcGetSelected('vc-narrador');
      const legendas = document.getElementById('vc-legendas').classList.contains('on');

      // Coletar imagens (base64)
      const imagens = [];
      for (let i = 0; i < 3; i++) {
        const inp = document.getElementById('vc-img-input-' + i);
        if (inp.files && inp.files[0]) {
          try {
            const b64  = await vcFileToBase64(inp.files[0]);
            const mime = inp.files[0].type || 'image/jpeg';
            imagens.push({ b64, mime });
          } catch(e) {}
        }
      }

      // Mudar para tela de geração
      vcShowStep('gerando');
      vcStartProgress();

      try {
        const roteiro = await vcGerarComHierarquia(prompt, formato, duracao, estilo, narrador, legendas, imagens);
        vcShowResultado(roteiro, prompt, formato, duracao, estilo, narrador);
      } catch(e) {
        clearInterval(_vcProgressTimer);
        vcShowStep('editor');
        // Limpar erro anterior antes de mostrar novo
        const oldErr2 = document.querySelector('#vc-step-editor .vc-err-msg');
        if (oldErr2) oldErr2.remove();
        // Mostrar erro visível dentro do card
        const errBox = document.createElement('div');
        errBox.className = 'status err';
        errBox.style.cssText = 'display:block;margin-top:12px;';
        errBox.textContent = '❌ ' + e.message;
        const card = document.querySelector('#vc-step-editor .card');
        if (card) {
          const old = card.querySelector('.vc-err-msg');
          if (old) old.remove();
          errBox.classList.add('vc-err-msg');
          card.appendChild(errBox);
          // Rola a tela até o erro — sem isso, a mensagem ficava fora da
          // área visível e parecia "sumir rápido" na transição de tela.
          errBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
        console.error('[Criador de Vídeo] Erro ao gerar roteiro:', e.message);
      }
    }

    // ── HIERARQUIA EXCLUSIVA DO CRIADOR DE VÍDEO ──────────────────────────
    // 1º Gemini Pro  → chave GLOBAL do servidor
    // 2º Nemotron    → chave OpenRouter da SUB-CONTA
    // 3º Nemotron    → chave OpenRouter GLOBAL do servidor
    // NÃO interfere com a hierarquia do gerador automático existente.
    // ──────────────────────────────────────────────────────────────────────

    const VC_SYSTEM_PROMPT = (formato, duracao, estilo, narrador, legendas) =>
      `Você é um roteirista especialista em vídeos para redes sociais de afiliados e criadores de conteúdo brasileiro.
Crie um roteiro completo para um vídeo ${formato} de ${duracao}, estilo ${estilo}, narrador ${narrador}${legendas ? ', com legendas automáticas' : ''}.

Responda EXATAMENTE neste formato JSON puro (sem markdown, sem backticks, sem comentários):
{
  "titulo": "Título chamativo do vídeo (máx 60 caracteres)",
  "gancho": "Frase de abertura impactante para os primeiros 3 segundos",
  "roteiro": "Roteiro completo cena a cena com timestamps. Ex: [00:00] Cena 1...",
  "narracao": "Texto completo da narração para ser gravado em voz off",
  "legenda": "Legenda completa para redes sociais com emojis e chamada para ação",
  "hashtags": "#tag1 #tag2 #tag3 #tag4 #tag5 #tag6 #tag7",
  "cta": "Call to action final do vídeo",
  "dicas": "3 dicas práticas de produção para este vídeo específico"
}`;

    function vcParseJson(raw) {
      try {
        const clean = raw.replace(/```json|```/g, '').trim();
        const match = clean.match(/\{[\s\S]*\}/);
        return match ? JSON.parse(match[0]) : null;
      } catch(e) { return null; }
    }

    // Carrega ai-settings da sub-conta ativa (openrouter_api_key)
    async function vcLoadSubSettings() {
      if (!SESSION) return {};
      const subId = _activeSubAccount ? _activeSubAccount.id : null;
      if (!subId) return {};
      try {
        const res = await fetch(API + '/api/subaccounts/' + subId + '/ai-settings', {
          headers: { 'Authorization': 'Bearer ' + SESSION.token }
        });
        if (!res.ok) return {};
        const data = await res.json();
        return data.settings || data || {};
      } catch(e) { return {}; }
    }

    // Carrega chave Gemini Pro global do servidor (endpoint exclusivo do Criador de Vídeo)
    async function vcLoadGlobalKeys() {
      try {
        const res = await fetch(API + '/api/subaccounts/system/gemini-key', {
          headers: { 'Authorization': 'Bearer ' + (SESSION ? SESSION.token : '') }
        });
        if (!res.ok) return {};
        const data = await res.json();
        // Retorna no formato esperado pelo orquestrador
        return { gemini_key: data.gemini_key || '', gemini_model: data.model || 'gemini-2.5-pro' };
      } catch(e) { return {}; }
    }

    // 1º tentativa: Gemini Pro com chave global
    async function vcChamarGemini(geminiKey, geminiModel, prompt, formato, duracao, estilo, narrador, legendas, imagens) {
      const parts = [];
      // Imagens primeiro (inline_data)
      for (const img of imagens) {
        parts.push({ inline_data: { mime_type: img.mime, data: img.b64 } });
      }
      parts.push({
        text: (imagens.length ? 'Usando as imagens acima como referência do produto, ' : '') +
              'Crie um roteiro para: ' + prompt
      });

      const body = {
        system_instruction: { parts: [{ text: VC_SYSTEM_PROMPT(formato, duracao, estilo, narrador, legendas) }] },
        contents: [{ role: 'user', parts }],
        generationConfig: { temperature: 0.85, maxOutputTokens: 2048 }
      };

      const res = await fetch(
        'https://generativelanguage.googleapis.com/v1beta/models/' + geminiModel + ':generateContent?key=' + geminiKey,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err.error && err.error.message) || 'Gemini erro ' + res.status);
      }
      const data = await res.json();
      const raw  = (data.candidates?.[0]?.content?.parts?.[0]?.text || '').trim();
      const parsed = vcParseJson(raw);
      if (!parsed) throw new Error('Gemini retornou resposta inválida.');
      return parsed;
    }

    // 2º/3º tentativa: Nemotron via OpenRouter
    async function vcChamarNemotron(orKey, prompt, formato, duracao, estilo, narrador, legendas, imagens) {
      const userContent = [];
      for (const img of imagens) {
        userContent.push({ type: 'image_url', image_url: { url: 'data:' + img.mime + ';base64,' + img.b64 } });
      }
      userContent.push({
        type: 'text',
        text: (imagens.length ? 'Usando as imagens acima como referência do produto, crie um roteiro para: ' : 'Crie um roteiro para: ') + prompt
      });

      const body = {
        model: 'nvidia/llama-3.1-nemotron-ultra-253b-v1:free',
        messages: [
          { role: 'system', content: VC_SYSTEM_PROMPT(formato, duracao, estilo, narrador, legendas) },
          { role: 'user',   content: userContent }
        ],
        temperature: 0.82,
        max_tokens: 2048
      };

      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + orKey,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'https://afilia.app',
          'X-Title': 'Afilia IA'
        },
        body: JSON.stringify(body)
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error((err.error && err.error.message) || 'OpenRouter erro ' + res.status);
      }
      const data = await res.json();
      const raw  = (data.choices?.[0]?.message?.content || '').trim();
      const parsed = vcParseJson(raw);
      if (!parsed) throw new Error('OpenRouter retornou resposta inválida.');
      return parsed;
    }

    // Orquestrador: chama o backend que gerencia a hierarquia Gemini → OpenRouter
    async function vcGerarComHierarquia(prompt, formato, duracao, estilo, narrador, legendas, imagens) {
      if (!SESSION) throw new Error('Faça login para usar a IA.');

      const subAccountId = _activeSubAccount ? _activeSubAccount.id : null;

      const body = { prompt, formato, duracao, estilo, narrador, legendas, subAccountId, imagens };

      const res = await fetch(API + '/api/ai/video-script', {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + SESSION.token,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Erro ao gerar roteiro.');
      if (!data.roteiro) throw new Error('Resposta inválida do servidor.');
      return data.roteiro;
    }

    // Animação de progresso
    let _vcProgressTimer = null;
    let _vcCurrentStep = 1;

    function vcVoltar() {
      if (_vcCurrentStep === "resultado") {
        vcGoStep(3);
        _vcCurrentStep = 3;
      } else if (_vcCurrentStep === "gerando") {
        return;
      } else if (_vcCurrentStep > 1) {
        vcGoStep(_vcCurrentStep - 1);
        _vcCurrentStep--;
      } else {
        if (confirm("Sair do Criador de Vídeo? O prompt será perdido.")) showDash();
      }
    }
    function vcStartProgress() {
      let pct = 0;
      const steps  = ['vc-si-0','vc-si-1','vc-si-2','vc-si-3','vc-si-4'];
      const targets = [15, 30, 55, 75, 95];

      // Reset
      steps.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.className = 'vc-check-item';
      });
      vcSetProgress(0);

      clearInterval(_vcProgressTimer);
      _vcProgressTimer = setInterval(() => {
        if (pct < 95) {
          pct = Math.min(pct + (Math.random() * 3 + 0.5), 95);
          vcSetProgress(Math.floor(pct));
          for (let i = 0; i < targets.length; i++) {
            const el = document.getElementById(steps[i]);
            if (!el) continue;
            if (pct >= targets[i]) {
              el.className = 'vc-check-item done';
            } else if (i === 0 || pct >= targets[i-1]) {
              el.className = 'vc-check-item active';
            }
          }
        }
      }, 180);
    }

    function vcSetProgress(pct) {
      const ring = document.getElementById('vc-progress-ring');
      const pctEl = document.getElementById('vc-progress-pct');
      if (!ring || !pctEl) return;
      const circumference = 427;
      ring.style.strokeDashoffset = circumference - (circumference * pct / 100);
      pctEl.textContent = pct + '%';
    }

    function vcShowResultado(roteiro, prompt, formato, duracao, estilo, narrador) {
      clearInterval(_vcProgressTimer);
      vcSetProgress(100);
      ['vc-si-0','vc-si-1','vc-si-2','vc-si-3','vc-si-4'].forEach(id => {
        const el = document.getElementById(id);
        if (el) { el.classList.remove('active'); el.classList.add('done'); }
      });

      setTimeout(() => {
        vcShowStep('resultado');
        const container = document.getElementById('vc-resultado-content');
        const legTxt = (roteiro.legenda || '') + (roteiro.hashtags ? '\n\n' + roteiro.hashtags : '');

        // Guarda o roteiro completo para o botão único de cópia
        window._vcRoteiroAtual = roteiro;
        window._vcPromptOriginal = prompt;

        container.innerHTML = `
          <div class="vc-result-hero">
            <div style="display:flex;align-items:center;gap:12px;margin-bottom:4px;">
              <div style="width:40px;height:40px;border-radius:12px;background:rgba(255,31,31,0.12);border:1px solid rgba(255,31,31,0.25);display:flex;align-items:center;justify-content:center;flex-shrink:0;">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#ff1f1f" stroke-width="2"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>
              </div>
              <div>
                <div style="font-size:9px;font-weight:700;color:rgba(255,31,31,0.5);letter-spacing:2px;text-transform:uppercase;">Roteiro Pronto</div>
                <div style="font-size:16px;font-weight:800;color:#fff;margin-top:2px;">${escapeHtml(roteiro.titulo || 'Roteiro Gerado')}</div>
              </div>
            </div>
            <div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap;">
              <span style="padding:5px 12px;border-radius:100px;background:rgba(255,31,31,0.1);border:1px solid rgba(255,31,31,0.2);font-size:11px;font-weight:600;color:rgba(255,31,31,0.7);">${escapeHtml(formato)}</span>
              <span style="padding:5px 12px;border-radius:100px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);font-size:11px;font-weight:600;color:rgba(255,255,255,0.4);">${escapeHtml(duracao)}</span>
              <span style="padding:5px 12px;border-radius:100px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.1);font-size:11px;font-weight:600;color:rgba(255,255,255,0.4);">${escapeHtml(estilo)}</span>
            </div>
          </div>

          <div class="vc-result-card" style="margin-top:12px;background:rgba(255,31,31,0.06);border-color:rgba(255,31,31,0.25);">
            <button class="vc-btn-gerar" style="margin:0;width:100%;" onclick="vcCopiarTudo()">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>
              Copiar Prompt Completo
            </button>
            <div style="font-size:11px;color:#8B8B8B;text-align:center;margin-top:8px;">Copia roteiro + narração + legenda + CTA + dicas + prompt em inglês, tudo junto</div>
            <div class="status" id="vc-copy-status" style="margin-top:8px;"></div>
          </div>

          ${roteiro.gancho ? `
          <div class="vc-result-card" style="margin-top:12px;">
            <div class="vc-result-label">🎯 Gancho de Abertura</div>
            <div class="vc-result-text">${escapeHtml(roteiro.gancho)}</div>
          </div>` : ''}

          <div class="vc-result-card">
            <div class="vc-result-label">🎬 Roteiro Completo</div>
            <div class="vc-result-text" id="vc-roteiro-text">${escapeHtml(roteiro.roteiro || '')}</div>
          </div>

          ${roteiro.narracao ? `
          <div class="vc-result-card">
            <div class="vc-result-label">🎙️ Narração — ${escapeHtml(narrador)} <span style="font-weight:400;color:#8B8B8B;">(${roteiro.narracao.length}/850)</span></div>
            <div class="vc-result-text">${escapeHtml(roteiro.narracao)}</div>
          </div>` : ''}

          ${legTxt ? `
          <div class="vc-result-card">
            <div class="vc-result-label">📱 Legenda + Hashtags</div>
            <div class="vc-result-text" id="vc-legenda-text">${escapeHtml(legTxt)}</div>
          </div>` : ''}

          ${roteiro.cta ? `
          <div class="vc-result-card">
            <div class="vc-result-label">🔥 Call to Action</div>
            <div class="vc-result-text">${escapeHtml(roteiro.cta)}</div>
          </div>` : ''}

          ${roteiro.dicas ? `
          <div class="vc-result-card">
            <div class="vc-result-label">💡 Dicas de Produção</div>
            <div class="vc-result-text">${escapeHtml(roteiro.dicas)}</div>
          </div>` : ''}

          <div class="vc-result-card" style="margin-top:12px;">
            <div class="vc-result-label" style="margin-bottom:10px;">Prompt para gerar o vídeo (EN)</div>
            <div id="vc-prompt-en-text" style="font-size:13px;color:#CFCFCF;line-height:1.6;word-break:break-word;">${escapeHtml(roteiro.video_prompt_en || prompt)}</div>
          </div>

          <div style="padding:0 16px 8px;">
            <div style="font-size:11px;font-weight:700;color:#8B8B8B;letter-spacing:1.5px;text-transform:uppercase;margin-bottom:12px;">Gerar vídeo com</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px;">

              <button onclick="openYoutubeCreate()" style="background:#151515;border:1px solid rgba(255,255,255,0.08);border-radius:16px;padding:14px 10px;display:flex;flex-direction:column;align-items:center;gap:7px;cursor:pointer;transition:border-color 0.2s;" onmouseover="this.style.borderColor='rgba(255,40,40,0.45)'" onmouseout="this.style.borderColor='rgba(255,255,255,0.08)'">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none"><rect width="24" height="24" rx="6" fill="#FF0000"/><polygon points="10,8 17,12 10,16" fill="#fff"/></svg>
                <span style="font-size:12px;font-weight:700;color:#fff;">YouTube Create</span>
                <span style="font-size:10px;color:#8B8B8B;">Edição automática</span>
              </button>

              <button onclick="vcAbrirVeo()" style="background:#151515;border:1px solid rgba(255,255,255,0.08);border-radius:16px;padding:14px 10px;display:flex;flex-direction:column;align-items:center;gap:7px;cursor:pointer;transition:border-color 0.2s;" onmouseover="this.style.borderColor='rgba(255,40,40,0.45)'" onmouseout="this.style.borderColor='rgba(255,255,255,0.08)'">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none"><rect width="24" height="24" rx="6" fill="#1A73E8"/><path d="M7 8l10 4-10 4V8z" fill="#fff"/><circle cx="17" cy="8" r="2.5" fill="#34A853"/></svg>
                <span style="font-size:12px;font-weight:700;color:#fff;">Veo 3.1</span>
                <span style="font-size:10px;color:#8B8B8B;">Google IA</span>
              </button>

              <button onclick="vcAbrirApp('vids')" style="background:#151515;border:1px solid rgba(255,255,255,0.08);border-radius:16px;padding:14px 10px;display:flex;flex-direction:column;align-items:center;gap:7px;cursor:pointer;transition:border-color 0.2s;" onmouseover="this.style.borderColor='rgba(255,40,40,0.45)'" onmouseout="this.style.borderColor='rgba(255,255,255,0.08)'">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none"><rect width="24" height="24" rx="6" fill="#34A853"/><text x="4" y="17" font-size="13" font-weight="bold" fill="#fff">Vids</text></svg>
                <span style="font-size:12px;font-weight:700;color:#fff;">Google Vids</span>
                <span style="font-size:10px;color:#8B8B8B;">Apresentações IA</span>
              </button>

              <button onclick="vcAbrirApp('gemini')" style="background:#151515;border:1px solid rgba(255,255,255,0.08);border-radius:16px;padding:14px 10px;display:flex;flex-direction:column;align-items:center;gap:7px;cursor:pointer;transition:border-color 0.2s;" onmouseover="this.style.borderColor='rgba(255,40,40,0.45)'" onmouseout="this.style.borderColor='rgba(255,255,255,0.08)'">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none"><rect width="24" height="24" rx="6" fill="#8B5CF6"/><path d="M12 5l2 6h6l-5 3.5 2 6L12 17l-5 3.5 2-6L4 11h6z" fill="#fff"/></svg>
                <span style="font-size:12px;font-weight:700;color:#fff;">Gemini</span>
                <span style="font-size:10px;color:#8B8B8B;">Multimodal IA</span>
              </button>

              <button onclick="vcAbrirApp('flow')" style="grid-column:1 / -1;background:#151515;border:1px solid rgba(255,255,255,0.08);border-radius:16px;padding:14px 10px;display:flex;flex-direction:column;align-items:center;gap:7px;cursor:pointer;transition:border-color 0.2s;" onmouseover="this.style.borderColor='rgba(255,40,40,0.45)'" onmouseout="this.style.borderColor='rgba(255,255,255,0.08)'">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none"><rect width="24" height="24" rx="6" fill="#F59E0B"/><path d="M12 5l5 7-5 7-5-7z" fill="#fff"/></svg>
                <span style="font-size:12px;font-weight:700;color:#fff;">Google Flow</span>
                <span style="font-size:10px;color:#8B8B8B;">Vídeo com Veo</span>
              </button>

            </div>

            <div id="vc-veo-status" class="status" style="display:none;margin-bottom:10px;"></div>

            ${window._vcProductId ? `
            <div id="vc-finalizar-wrap" style="margin-top:4px;">
              <button class="btn" style="width:100%;" onclick="vcFinalizarEEnviar()" id="vc-finalizar-btn">
                Finalizar
              </button>
              <div class="status" id="vc-finalizar-status" style="margin-top:8px;"></div>
              <div id="vc-upload-wrap" style="display:none;margin-top:14px;">
                <div style="font-size:11px;font-weight:700;color:#8B8B8B;letter-spacing:1px;text-transform:uppercase;margin-bottom:8px;">Já gerou o vídeo?</div>
                <button class="btn" style="width:100%;" onclick="vcEnviarVideo()" id="vc-enviar-video-btn">Vídeo pronto</button>
                <div class="status" id="vc-enviar-status" style="margin-top:8px;"></div>
              </div>
            </div>
            ` : `
            <div class="status" style="margin-top:4px;" >Este roteiro não está vinculado a um produto — abra o Criador de Vídeo a partir de um produto (em "Produtos") para poder publicar e enviar o vídeo pronto.</div>
            `}

            <button class="vc-btn-secondary" style="margin:12px 0 0;width:100%;" onclick="vcNovoVideo()">Criar novo vídeo</button>
          </div>
        `;
      }, 600);
    }

    // Cria o pacote (content + package) a partir do roteiro já gerado,
    // liberando a seção de upload do vídeo pronto. Chamada uma única vez;
    // se já existir um packageId para este roteiro, só reabre a seção.
    async function vcFinalizarEEnviar() {
      const st = document.getElementById('vc-finalizar-status');
      const btn = document.getElementById('vc-finalizar-btn');

      if (window._vcPackageId) {
        document.getElementById('vc-upload-wrap').style.display = 'block';
        return;
      }

      if (!window._vcProductId) {
        showStatus(st, 'Este roteiro não está vinculado a um produto.', 'err');
        return;
      }

      btn.disabled = true;
      btn.textContent = 'Finalizando...';
      try {
        const res = await fetch(API + '/api/ai/video-script/finalizar', {
          method: 'POST',
          headers: {
            'Authorization': 'Bearer ' + SESSION.token,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            roteiro: window._vcRoteiroAtual,
            productId: window._vcProductId,
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Erro ao finalizar roteiro.');

        window._vcPackageId = data.packageId;
        showStatus(st, 'Pronto! Confirme quando o vídeo estiver gerado.', 'ok');
        document.getElementById('vc-upload-wrap').style.display = 'block';
        btn.textContent = 'Finalizado';
      } catch(e) {
        showStatus(st, 'Erro: ' + e.message, 'err');
        btn.disabled = false;
        btn.textContent = 'Finalizar';
      }
    }

    // Dispara Push 2 a partir do Criador de Vídeo via confirm-ready.
    async function vcEnviarVideo() {
      const btn = document.getElementById('vc-enviar-video-btn');
      const st = document.getElementById('vc-enviar-status');

      if (!window._vcPackageId) {
        showStatus(st, 'Finalize o roteiro primeiro.', 'err');
        return;
      }

      btn.disabled = true;
      btn.textContent = 'Confirmando...';
      showStatus(st, 'Aguarde, finalizando o pacote...', 'info');
      try {
        // 1. Busca o pacote para extrair o videoId
        const res = await fetch(API + '/api/packaging/' + window._vcPackageId, {
          headers: { 'Authorization': 'Bearer ' + SESSION.token }
        });
        const pkg = await res.json();
        if (!res.ok) throw new Error(pkg.error || 'Erro ao buscar pacote (status ' + res.status + ')');

        console.log('[vcEnviarVideo] pkg response:', JSON.stringify(pkg));

        const p = pkg.package || pkg.data || pkg;
        const videoId = p.video_id || p.videoId || p.video?.id || pkg.video_id || pkg.videoId;

        if (!videoId) {
          throw new Error('videoId não encontrado. JSON: ' + JSON.stringify(pkg).slice(0, 300));
        }

        // 2. Confirm-ready dispara Push 2 no backend
        const res2 = await fetch(API + '/api/video/' + videoId + '/confirm-ready', {
          method: 'POST',
          headers: { 'Authorization': 'Bearer ' + SESSION.token }
        });
        const data2 = await res2.json();
        if (!res2.ok) throw new Error(data2.error || 'Erro ao confirmar vídeo.');

        showStatus(st, 'Vídeo confirmado! Aguarde o Push com legenda e hashtags.', 'ok');
        btn.textContent = 'Confirmado ✓';
      } catch(e) {
        showStatus(st, 'Erro: ' + e.message, 'err');
        btn.disabled = false;
        btn.textContent = 'Vídeo pronto';
      }
    }

    // ── BOTÃO ÚNICO: copia tudo que a IA gerou, num bloco só, formatado ──
    function vcCopiarTudo() {
      const r = window._vcRoteiroAtual || {};
      const st = document.getElementById('vc-copy-status');

      // O texto copiado para o gerador de vídeo (YouTube Create/Veo) segue o
      // MESMO padrão já usado em todo o resto do app (push1/push2): só o
      // prompt de vídeo em inglês + a narração em português, separados por
      // uma linha em branco. Título, gancho, roteiro completo, legenda,
      // CTA e dicas de produção são conteúdo de LEITURA na tela — nunca
      // devem entrar no texto colado no campo de prompt, pois o limite de
      // 900 caracteres do YouTube Create é para o prompt+narração, não
      // para o roteiro inteiro.
      const videoPromptEn = r.video_prompt_en || window._vcPromptOriginal || '';
      const narracao = r.narracao || '';
      const textoCompleto = narracao ? (videoPromptEn + '\n\n' + narracao) : videoPromptEn;

      navigator.clipboard.writeText(textoCompleto)
        .then(() => showStatus(st, 'Prompt + narração copiados! Cole no gerador de vídeo.', 'ok'))
        .catch(() => showStatus(st, 'Não foi possível copiar. Selecione o texto manualmente.', 'err'));
    }

    function vcAbrirApp(app) {
      const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);
      const isAndroid = /Android/.test(navigator.userAgent);
      const links = {
        gemini: {
          ios:     'https://apps.apple.com/app/google-gemini/id6477489729',
          android: 'https://play.google.com/store/apps/details?id=com.google.android.apps.bard',
          web:     'https://gemini.google.com'
        },
        flow: {
          ios:     'https://apps.apple.com/br/app/google-flow/id6751294549',
          android: 'https://play.google.com/store/apps/details?id=com.google.android.apps.labs.whisk',
          web:     'https://labs.google/flow'
        },
        vids: {
          ios:     'https://apps.apple.com/app/google-vids/id6504171482',
          android: 'https://play.google.com/store/apps/details?id=com.google.android.apps.docs.editors.vids',
          web:     'https://vids.google.com'
        }
      };
      const l = links[app];
      if (!l) return;
      const url = isIOS ? l.ios : isAndroid ? l.android : l.web;
      window.open(url, '_blank');
    }

    // vcCopiarPromptEn removida — substituída pelo botão único vcCopiarTudo()

    function vcAbrirVeo() {
      const st = document.getElementById('vc-veo-status');
      showStatus(st, 'Veo 3.1 em integração — em breve disponível. Por enquanto copie o prompt e use no Google AI Studio.', 'info');
      setTimeout(() => window.open('https://aistudio.google.com', '_blank'), 1200);
    }

    function vcNovoVideo() {
      document.getElementById('vc-prompt').value = '';
      document.getElementById('vc-prompt-count').textContent = '0/1500';
      for (let i = 0; i < 3; i++) {
        const inp  = document.getElementById('vc-img-input-' + i);
        const prev = document.getElementById('vc-img-preview-' + i);
        const slot = document.getElementById('vc-img-slot-' + i);
        const plus = document.getElementById('vc-img-plus-' + i);
        const lbl  = document.getElementById('vc-img-lbl-' + i);
        if (inp)  inp.value = '';
        if (prev) { prev.style.display = 'none'; prev.src = ''; }
        if (slot) slot.classList.remove('has-img');
        if (plus) plus.style.display = 'flex';
        if (lbl)  lbl.style.display  = '';
      }
      const leg = document.getElementById('vc-legendas');
      if (leg) leg.classList.remove('on');
      vcGoStep(1);
    }

  


    // ═══════════════════════════════════════════════════════════════
    // CRIAR VÍDEO · PLANEJADOR  (link do produto → plano de cenas)
    // Só texto: monta o plano (cenas, prompts em inglês, narração) para o
    // afiliado revisar. A geração automática do vídeo ainda não está ligada.
    // Backend: /api/videoplan  (ver PLANO_MESTRE_KAGGLE_AFILIA.md, seção 16)
    // ═══════════════════════════════════════════════════════════════
    const VP_PADRAO = {
      presenca_humana: 'mao_segurando', genero_pessoa: 'indiferente', idade_pessoa: 'adulto',
      estilo_video: 'dinamico', perspectiva: 'terceira_pessoa', perfil: 'pessoa_comum',
      interacao_produto: true, narracao_modo: 'por_cena', voz: 'feminina', musica: false,
      n_cenas: 4, continuidade: 'cenas_independentes'
    };
    const VP_ROTULO_NARRACAO = {
      nenhuma: 'sem narração', por_cena: 'narração por cena',
      so_final: 'narração só no final', arquivo_separado: 'narração em áudio separado'
    };
    const VP_TIPO = { gancho: 'Gancho', desenvolvimento: 'Desenvolvimento', cta: 'Chamada final' };
    let _vp = { product: null, prefs: null, plano: null, view: 'link', ocupado: false, subId: null, timer: null, msgTimer: null, chat: [], chatBusy: false, favs: [], favSel: null, modelo: null, favManage: false, favApagar: null, imagens: [], formato: null };
    _vp.formato = vpLerFormato();
    _vp.projectId = null;

    function vpEl(id) { return document.getElementById(id); }
    document.addEventListener('input', function (e) {
      if (e.target && e.target.id === 'vp-link') {
        try { localStorage.setItem('wa_draft_vplink', e.target.value); } catch (err) {}
      }
    });

    function vpMsg(texto, ok) {
      const el = vpEl('vp-msg');
      if (!el) return;
      clearTimeout(_vp.msgTimer);
      if (!texto) { el.style.display = 'none'; return; }
      el.className = ok ? 'vp-ok' : 'vp-erro';
      el.textContent = texto;
      el.style.display = 'block';
      _vp.msgTimer = setTimeout(() => { el.style.display = 'none'; }, 9000);
    }

    async function vpApi(path, opts) {
      if (!SESSION || !SESSION.token) throw new Error('Sua sessão expirou. Entre de novo.');
      const res = await fetch(API + '/api/videoplan' + path, Object.assign({
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + SESSION.token }
      }, opts || {}));
      let data = {};
      try { data = await res.json(); } catch (e) {}
      if (res.status === 401) throw new Error('Sua sessão expirou. Entre de novo.');
      if (!res.ok) throw new Error(data.error || ('Erro ' + res.status));
      return data;
    }

    function showVideoModeScreen() {
      hideAllCards();
      const sec = vpEl('videoModeSection');
      if (sec) sec.style.display = 'block';
      vpEl('bottomNav').style.display = 'flex';
      vpEl('headerActions').style.display = 'flex';
      setActiveNav('navVideoIA');
    }

    function showVideoPlanScreen() {
      hideAllCards();
      vpEl('videoPlanSection').style.display = 'block';
      vpEl('bottomNav').style.display = 'flex';
      vpEl('headerActions').style.display = 'flex';
      setActiveNav('navVideoIA');
      vpMsg('');
      vpMostrar(_vp.product ? 'estudio' : 'link');
      vpCarregarDefaults().then(() => { if (_vp.product) vpCarregarFavoritos(); });
    }

    function vpMostrar(v) {
      ['link', 'prefs', 'estudio', 'loading', 'plano'].forEach(x => {
        const el = vpEl('vp-v-' + x);
        if (el) el.style.display = (x === v) ? 'block' : 'none';
      });
      _vp.view = v;
      if (v === 'link') vpHistCarregar();
      const barra = vpEl('st-bar'); if (barra) barra.style.display = (v === 'estudio') ? 'flex' : 'none';
      if (v === 'prefs') vpRenderFormato();
      if (v === 'estudio') stRender();
      if (v === 'link') {
        _saveLastScreen('vplink');
        const li = vpEl('vp-link');
        if (li && !li.value) { try { const d = localStorage.getItem('wa_draft_vplink'); if (d) li.value = d; } catch (e) {} }
      }
      try { window.scrollTo({ top: 0, behavior: 'auto' }); } catch (e) {}
    }

    function vpVoltar() {
      if (_vp.view === 'loading') return;
      if (_vp.view === 'estudio') return vpMostrar('link');
      if (_vp.view === 'plano') return vpMostrar('estudio');
      if (_vp.view === 'prefs') return vpMostrar(_vp.product ? 'estudio' : 'link');
      showVideoModeScreen();
    }

    async function vpCarregarDefaults() {
      try { await _ensureSubAccounts(); } catch (e) {}
      const subId = _activeSubAccount ? _activeSubAccount.id : null;
      // Trocou de sub-conta: recarrega os padrões dela
      if (_vp.prefs && _vp.subId === subId) { vpRenderPrefs(); return; }
      try {
        const q = subId ? ('?subAccountId=' + encodeURIComponent(subId)) : '';
        const d = await vpApi('/defaults' + q);
        _vp.prefs = Object.assign({}, VP_PADRAO, d.preferencias || {});
      } catch (e) {
        _vp.prefs = Object.assign({}, VP_PADRAO);
        vpMsg('Não consegui carregar seus padrões. Usei os padrões do app.');
      }
      _vp.subId = subId;
      vpRenderPrefs();
    }

    async function vpBuscarProduto() {
      if (_vp.ocupado) return;
      const link = (vpEl('vp-link').value || '').trim();
      if (!link) { vpMsg('Cole o link do produto.'); return; }
      const btn = vpEl('vp-btn-link');
      _vp.ocupado = true; btn.disabled = true; btn.textContent = 'Buscando produto…';
      vpMsg('');
      try {
        try { await _ensureSubAccounts(); } catch (e) {}
        const d = await vpApi('/product', {
          method: 'POST',
          body: JSON.stringify({ link: link, subAccountId: _activeSubAccount ? _activeSubAccount.id : undefined })
        });
        _vp.product = d.product;
        _vp.plano = null;
        _vp.chat = [];
        try { localStorage.removeItem('wa_draft_vplink'); } catch (e) {}
        _vp.favSel = null; _vp.modelo = null; _vp.imagens = [];
        _st = stNovo();
        _vp.projectId = null;
        vpCriarProjeto(link);
        vpRenderProduto();
        vpMostrar('estudio');
        vpCarregarDefaults().then(() => vpCarregarFavoritos()).then(() => {
          const padrao = _vp.favs.find(f => f.isDefault);
          if (padrao && !_vp.favSel) vpFavAplicar(padrao.id);
        });
      } catch (e) {
        vpMsg(e.message);
      } finally {
        _vp.ocupado = false; btn.disabled = false; btn.textContent = 'Buscar produto';
      }
    }

    function vpRenderProduto() {
      const box = vpEl('vp-prod');
      const p = _vp.product;
      box.textContent = '';
      if (!p) return;
      if (p.imageUrl && /^https:\/\//i.test(p.imageUrl)) {
        const img = document.createElement('img');
        img.src = p.imageUrl; img.alt = '';
        box.appendChild(img);
      }
      const info = document.createElement('div'); info.className = 'vp-prod-info';
      const nome = document.createElement('div'); nome.className = 'vp-prod-nome'; nome.textContent = p.name || 'Produto';
      info.appendChild(nome);
      const preco = Number(p.price);
      if (preco > 0) {
        const pr = document.createElement('div'); pr.className = 'vp-prod-preco';
        pr.textContent = 'R$ ' + preco.toFixed(2).replace('.', ',');
        info.appendChild(pr);
      }
      box.appendChild(info);
      const trocar = document.createElement('div'); trocar.className = 'vp-prod-trocar'; trocar.textContent = 'Trocar';
      trocar.onclick = function () { _vp.product = null; _vp.plano = null; _vp.chat = []; _vp.favSel = null; _vp.modelo = null; _vp.imagens = []; _vp.projectId = null; _st = stNovo(); vpEl('vp-link').value = ''; vpMostrar('link'); };
      box.appendChild(trocar);
      vpRenderImagens();
    }

    // ── Imagens de referência (o "+" do Create/Flow) ─────────────────
    const VP_IMG_MAX = 4;
    const VP_PAPEIS = ['pessoa', 'cenario', 'estilo', 'produto'];
    const VP_PAPEL_ROTULO = { pessoa: 'Pessoa', cenario: 'Cenário', estilo: 'Estilo', produto: 'Produto' };

    function vpRenderImagens() {
      const box = vpEl('vp-imgs');
      if (!box) return;
      box.textContent = '';
      const p = _vp.product;
      if (p && p.imageUrl && /^https:\/\//i.test(p.imageUrl)) {
        const t = document.createElement('div'); t.className = 'vp-img-t';
        const im = document.createElement('img'); im.className = 'vp-img-f'; im.src = p.imageUrl; im.alt = '';
        const l = document.createElement('div'); l.className = 'vp-img-papel fixo'; l.textContent = 'Principal';
        t.appendChild(im); t.appendChild(l); box.appendChild(t);
      }
      _vp.imagens.forEach(function (img) {
        const t = document.createElement('div'); t.className = 'vp-img-t';
        const im = document.createElement('img'); im.className = 'vp-img-f'; im.src = img.dataUrl; im.alt = '';
        const x = document.createElement('div'); x.className = 'vp-img-x'; x.textContent = '×';
        x.onclick = function () { _vp.imagens = _vp.imagens.filter(function (o) { return o.id !== img.id; }); vpAutoSalvar(['imagens']); vpRenderImagens(); };
        const l = document.createElement('div'); l.className = 'vp-img-papel'; l.textContent = VP_PAPEL_ROTULO[img.papel];
        l.onclick = function () { img.papel = VP_PAPEIS[(VP_PAPEIS.indexOf(img.papel) + 1) % VP_PAPEIS.length]; vpAutoSalvar(['imagens']); vpRenderImagens(); };
        t.appendChild(im); t.appendChild(x); t.appendChild(l); box.appendChild(t);
      });
      const mais = document.createElement('div');
      mais.className = 'vp-img-mais' + (_vp.imagens.length >= VP_IMG_MAX ? ' off' : '');
      mais.textContent = '+';
      mais.onclick = function () { vpEl('vp-img-input').click(); };
      box.appendChild(mais);
      stRenderBarraImgs();
    }

    // Reduz a foto no aparelho (lado maior 1024 px, JPEG) antes de guardar.
    function vpReduzirImagem(file) {
      return new Promise(function (resolve, reject) {
        const url = URL.createObjectURL(file);
        const im = new Image();
        im.onload = function () {
          const esc = Math.min(1, 1024 / Math.max(im.width, im.height));
          const c = document.createElement('canvas');
          c.width = Math.round(im.width * esc); c.height = Math.round(im.height * esc);
          c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
          URL.revokeObjectURL(url);
          resolve(c.toDataURL('image/jpeg', 0.82));
        };
        im.onerror = function () { URL.revokeObjectURL(url); reject(new Error('Não consegui abrir essa imagem.')); };
        im.src = url;
      });
    }

    async function vpImgEscolhidas(input) {
      const arquivos = Array.prototype.slice.call(input.files || []);
      input.value = '';
      for (const f of arquivos) {
        if (_vp.imagens.length >= VP_IMG_MAX) { vpMsg('Máximo de ' + VP_IMG_MAX + ' imagens extras.'); break; }
        if (!/^image\//.test(f.type)) continue;
        try {
          const dataUrl = await vpReduzirImagem(f);
          _vp.imagens.push({ id: Date.now() + '-' + Math.random().toString(36).slice(2, 7), dataUrl: dataUrl, papel: 'pessoa' });
        } catch (e) { vpMsg(e.message); }
      }
      vpAutoSalvar(['imagens']);
      vpRenderImagens();
    }

    // ═══════════════════════════════════════════════════════════════
    // SERVIDOR DE VÍDEO · conta Kaggle do afiliado + geração dos clipes
    // Backend: /api/videogen
    // ═══════════════════════════════════════════════════════════════
    let _vg = { connected: false, username: null, jobAtivo: null, apagar: false, timer: null, jobId: null, urls: [] };

    async function vgApi(path, opts) {
      if (!SESSION || !SESSION.token) throw new Error('Sua sessão expirou. Entre de novo.');
      const res = await fetch(API + '/api/videogen' + path, Object.assign({
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + SESSION.token }
      }, opts || {}));
      let data = {};
      try { data = await res.json(); } catch (e) {}
      if (res.status === 401) throw new Error('Sua sessão expirou. Entre de novo.');
      if (!res.ok) throw new Error(data.error || ('Erro ' + res.status));
      return data;
    }

    function vgEl(tag, cls, txt) {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (txt != null) e.textContent = txt;
      return e;
    }

    async function vgCarregar() {
      try {
        const d = await vgApi('/status');
        _vg.connected = !!d.connected; _vg.username = d.username; _vg.jobAtivo = d.jobAtivo;
      } catch (e) { /* mantém o último estado */ }
      vgRender();
    }

    function vgRender() {
      const box = document.getElementById('vg-body');
      if (!box) return;
      box.textContent = '';
      const tag = document.getElementById('vg-tagline');
      if (_vg.connected) {
        if (tag) tag.textContent = 'Conectado como ' + _vg.username;
        box.appendChild(vgEl('div', 'apps-desc', _vg.jobAtivo
          ? 'Gerando um vídeo agora. Acompanhe na tela do plano.'
          : 'Pronto. Monte um plano em Criar Vídeo e toque em "Gerar vídeo no Kaggle". Você não precisa abrir o Kaggle.'));
        const row = vgEl('div', 'apps-btn-row');
        const b = vgEl('button', 'apps-btn', _vg.apagar ? 'Toque de novo para desconectar' : 'Desconectar');
        b.onclick = vgDesconectar;
        row.appendChild(b);
        box.appendChild(row);
        return;
      }
      if (tag) tag.textContent = 'Gere vídeos com a GPU grátis do Kaggle';
      const passos = [
        ['1. Conta:', ' crie sua conta no Kaggle e verifique seu celular (o Kaggle exige para liberar GPU).'],
        ['2. Token:', ' em Settings → API, toque em "Generate New Token" e copie o texto.'],
        ['3. Cole aqui:', ' seu usuário do Kaggle e o token. Fica guardado criptografado.']
      ];
      passos.forEach(function (p) {
        const s = vgEl('div', 'vg-step'); s.appendChild(vgEl('b', null, p[0])); s.appendChild(document.createTextNode(p[1])); box.appendChild(s);
      });
      const row = vgEl('div', 'apps-btn-row');
      const a1 = vgEl('a', 'apps-btn', '🌐 Criar conta'); a1.href = 'https://www.kaggle.com/account/login'; a1.target = '_blank';
      const a2 = vgEl('a', 'apps-btn primary', '🔑 Gerar token'); a2.href = 'https://www.kaggle.com/settings/api'; a2.target = '_blank';
      row.appendChild(a1); row.appendChild(a2); box.appendChild(row);
      const u = vgEl('input', 'vp-input'); u.id = 'vg-user'; u.placeholder = 'Seu usuário do Kaggle'; u.autocomplete = 'off'; u.style.marginTop = '12px';
      const t = vgEl('input', 'vp-input'); t.id = 'vg-token'; t.type = 'password'; t.placeholder = 'Cole o token aqui'; t.autocomplete = 'off'; t.style.marginTop = '8px';
      const c = vgEl('button', 'vc-btn-gerar', 'Conectar'); c.id = 'vg-btn-conectar'; c.style.marginTop = '12px'; c.onclick = vgConectar;
      const m = vgEl('div', 'vp-hint'); m.id = 'vg-msg';
      box.appendChild(u); box.appendChild(t); box.appendChild(c); box.appendChild(m);
    }

    function vgMsg(texto) { const m = document.getElementById('vg-msg'); if (m) m.textContent = texto || ''; }

    async function vgConectar() {
      const btn = document.getElementById('vg-btn-conectar');
      const username = (document.getElementById('vg-user').value || '').trim();
      const token = (document.getElementById('vg-token').value || '').trim();
      vgMsg('');
      btn.disabled = true; btn.textContent = 'Conferindo com o Kaggle...';
      try {
        const d = await vgApi('/connect', { method: 'POST', body: JSON.stringify({ username: username, token: token }) });
        _vg.connected = true; _vg.username = d.username; _vg.apagar = false;
        vgRender();
      } catch (e) {
        vgMsg(e.message);
        btn.disabled = false; btn.textContent = 'Conectar';
      }
    }

    async function vgDesconectar() {
      if (!_vg.apagar) { _vg.apagar = true; vgRender(); setTimeout(function () { _vg.apagar = false; vgRender(); }, 4000); return; }
      try { await vgApi('/connect', { method: 'DELETE' }); _vg.connected = false; _vg.username = null; } catch (e) {}
      _vg.apagar = false; vgRender();
    }

    // ═══════════════════════════════════════════════════════════════
    // FORMATO DO VÍDEO (Atalhos)
    // ═══════════════════════════════════════════════════════════════
    function vpLerFormato() {
      const VP_FMT_PADRAO = { proporcao: '9:16', qualidade: 480, segundos: 8 };
      try {
        const f = JSON.parse(localStorage.getItem('wa_vp_formato') || '{}');
        return {
          proporcao: ['9:16', '16:9', '1:1'].indexOf(f.proporcao) >= 0 ? f.proporcao : VP_FMT_PADRAO.proporcao,
          qualidade: [320, 480, 720, 1080].indexOf(f.qualidade) >= 0 ? f.qualidade : VP_FMT_PADRAO.qualidade,
          segundos: [6, 8, 10].indexOf(f.segundos) >= 0 ? f.segundos : VP_FMT_PADRAO.segundos
        };
      } catch (e) { return Object.assign({}, VP_FMT_PADRAO); }
    }

    function vpFmtPick(el) {
      const k = el.parentElement.dataset.fk;
      _vp.formato[k] = k === 'proporcao' ? el.dataset.value : parseInt(el.dataset.value, 10);
      try { localStorage.setItem('wa_vp_formato', JSON.stringify(_vp.formato)); } catch (e) {}
      vpAutoSalvar(['formato']);
      vpRenderFormato();
    }

    function vpRenderFormato() {
      const f = _vp.formato;
      document.querySelectorAll('#vp-fmt-card [data-fk]').forEach(function (row) {
        row.querySelectorAll('.vc-chip').forEach(function (c) { c.classList.toggle('active', c.dataset.value === String(f[row.dataset.fk])); });
      });
      const n = _vp.plano ? _vp.plano.cenas.length : ((_vp.prefs && _vp.prefs.n_cenas) || 4);
      const t = vpEl('vp-fmt-total');
      if (t) t.textContent = n + (n === 1 ? ' cena' : ' cenas') + ' × ' + f.segundos + ' s = ' + (n * f.segundos) + ' segundos de vídeo';
      stRender();
    }

    // ═══════════════════════════════════════════════════════════════
    // ESTÚDIO (o fluxo do Flow: cena em palco, storyboard, barra de criação)
    // ═══════════════════════════════════════════════════════════════
    function stNovo() { return { sel: 's1', cenas: {}, jobId: null, jobKind: null, jobCena: null, inicio: 0, timer: null, baixando: {}, play: null, erro: null, parando: false, status: null, emJob: false }; }
    let _st = stNovo();
    const ST_FRASES = ['Lendo o produto…', 'Pensando nas cenas…', 'Escrevendo os prompts…', 'Ajustando a narração…', 'Quase pronto…'];

    function stAtalhos(paraFormato) {
      vpMostrar('prefs');
      vpRenderFormato();
      if (paraFormato) { const c = vpEl('vp-fmt-card'); if (c) setTimeout(function () { c.scrollIntoView({ block: 'start' }); }, 50); }
    }

    function stTrocar() { _vp.product = null; _vp.plano = null; _vp.chat = []; _vp.favSel = null; _vp.modelo = null; _vp.imagens = []; _vp.projectId = null; _st = stNovo(); vpEl('vp-link').value = ''; vpMostrar('link'); }

    // itens do storyboard: cada cena + as continuações dela
    function stItens() {
      const out = [];
      ((_vp.plano && _vp.plano.cenas) || []).forEach(function (c, i) {
        const n = i + 1, s = _st.cenas[n] || {};
        out.push({ key: 's' + n, n: n, idx: i, cena: c, estado: s.estado || 'vazio', url: s.url || null, jobId: s.jobId, num: n, ext: false });
        (s.ext || []).forEach(function (e) {
          out.push({ key: 'e' + e.jobId, n: n, idx: i, cena: c, estado: e.estado, url: e.url || null, jobId: e.jobId, num: 1, ext: true });
        });
      });
      return out;
    }

    function stSelecionado() {
      const itens = stItens();
      return itens.find(function (x) { return x.key === _st.sel; }) || itens[0] || null;
    }

    function stSel(key) { stParar(); _st.sel = key; stRender(); }

    function stRender() {
      if (_vp.view !== 'estudio' || !_vp.product) return;
      stRenderTopo(); stRenderStage(); stRenderBoard(); stRenderDetalhe(); stRenderBarraImgs(); stRenderBotao(); stRenderGen();
    }

    function stRenderTopo() {
      const p = _vp.product;
      const t = vpEl('st-thumb');
      if (p.imageUrl && /^https:\/\//i.test(p.imageUrl)) { t.src = p.imageUrl; t.style.display = ''; } else { t.style.display = 'none'; }
      vpEl('st-nome').textContent = p.name || 'Produto';
      vpEl('st-chip-fmt').textContent = _vp.formato.proporcao + ' · ' + _vp.formato.qualidade + 'p · ' + _vp.formato.segundos + 's';
      const m = vpEl('st-msg');
      const ultima = _vp.chat.filter(function (x) { return x.role === 'assistant'; }).slice(-1)[0];
      const texto = ultima ? ultima.text : (_vp.plano && _vp.plano.entendimento) || '';
      m.textContent = texto; m.style.display = texto ? 'block' : 'none';
    }

    function stRenderStage() {
      const f = _vp.formato.proporcao.split(':');
      const ar = parseInt(f[0], 10) / parseInt(f[1], 10);
      const larg = Math.min(Math.min(window.innerWidth, 420) - 32, Math.round(window.innerHeight * 0.46 * ar));
      const fr = vpEl('st-frame');
      fr.style.width = larg + 'px'; fr.style.height = Math.round(larg / ar) + 'px';
      const it = stSelecionado();
      const img = vpEl('st-img'), vid = vpEl('st-video'), over = vpEl('st-over'), cap = vpEl('st-cap');
      const foto = (_vp.product.imageUrl && /^https:\/\//i.test(_vp.product.imageUrl)) ? _vp.product.imageUrl : '';
      img.src = foto; img.style.display = foto ? '' : 'none';
      cap.style.display = 'none';
      vpEl('st-badge').textContent = !it ? 'Foto do produto' : (it.url ? (it.ext ? 'Cena ' + it.n + ' · continuação' : 'Cena ' + it.n) : 'Cena ' + it.n + ' · foto inicial, sem vídeo ainda');
      if (it && it.url) {
        if (vid.getAttribute('data-src') !== it.url) { vid.src = it.url; vid.setAttribute('data-src', it.url); }
        vid.style.display = ''; img.style.display = 'none'; over.style.display = 'none';
      } else {
        vid.pause(); vid.removeAttribute('src'); vid.removeAttribute('data-src'); vid.style.display = 'none';
        let txt = '';
        if (_st.criando) txt = _st.frase || ST_FRASES[0];
        else if (_st.ajustando) txt = 'Ajustando o plano…';
        else if (it && it.estado === 'gerando') txt = 'Gerando a cena ' + it.n + '…';
        else if (it && it.estado === 'fila') txt = 'Na fila…';
        else if (it && it.estado === 'erro') txt = 'Esta cena não saiu. Toque em Refazer.';
        else if (!_vp.plano) txt = 'Escreva o que você quer na barra abaixo e toque em “Criar plano”.';
        else if (it && it.estado === 'vazio') txt = 'Ainda sem vídeo. Esta é a foto inicial da cena. Toque em “▶ Gerar vídeo” para criar.';
        over.style.display = txt ? 'flex' : 'none';
        vpEl('st-over-txt').textContent = txt;
      }
      const temClipe = stItens().some(function (x) { return x.url; });
      const pb = vpEl('st-play'); pb.style.display = temClipe ? '' : 'none';
      pb.textContent = _st.play ? '■ Parar prévia' : '▶ Assistir sequência';
    }

    function stRenderBoard() {
      const box = vpEl('st-board');
      box.textContent = '';
      const itens = stItens();
      if (!itens.length) {
        box.appendChild(vgEl('div', 'st-vazio', _st.criando ? 'Montando as cenas…' : 'Escreva o que você quer na barra abaixo e toque em “Criar plano”. As cenas aparecem aqui, como num storyboard. Em “⚙ Atalhos” você ajusta formato, tom, pessoas e favoritos.'));
        return;
      }
      const f = _vp.formato.proporcao.split(':');
      const ar = parseInt(f[0], 10) / parseInt(f[1], 10);
      const foto = (_vp.product.imageUrl && /^https:\/\//i.test(_vp.product.imageUrl)) ? _vp.product.imageUrl : '';
      const cur = stSelecionado();
      itens.forEach(function (it) {
        const card = vgEl('div', 'st-card' + (cur && cur.key === it.key ? ' sel' : ''));
        card.onclick = function () { stSel(it.key); };
        const t = vgEl('div', 'st-card-t'); t.style.height = Math.round(96 / ar) + 'px';
        if (it.url) {
          const v = document.createElement('video'); v.src = it.url + '#t=0.1'; v.muted = true; v.playsInline = true; v.preload = 'metadata'; t.appendChild(v);
        } else if (foto) {
          const im = document.createElement('img'); im.src = foto; im.className = 'dim'; im.alt = ''; t.appendChild(im);
        }
        t.appendChild(vgEl('div', 'st-dot ' + (it.estado === 'vazio' ? '' : it.estado)));
        card.appendChild(t);
        card.appendChild(vgEl('div', 'st-card-l', it.ext ? '＋ continuação' : 'Cena ' + it.n));
        box.appendChild(card);
      });
    }

    function stRenderDetalhe() {
      const box = vpEl('st-detalhe');
      box.textContent = '';
      const it = stSelecionado();
      if (!it) return;
      const g = vgEl('div', 'vc-glass');
      const parado = !_st.emJob;
      if (!it.ext) {
        g.appendChild(vgEl('div', 'vc-glass-title', 'Cena ' + it.n + (VP_TIPO[it.cena.tipo] ? ' · ' + VP_TIPO[it.cena.tipo] : '') + ' · ' + _vp.formato.segundos + ' s'));
        const l1 = vgEl('div', 'vp-label', '🎙️ Narração'); l1.style.marginTop = '0'; g.appendChild(l1);
        const t1 = vgEl('textarea', 'vp-ta'); t1.rows = 2; t1.maxLength = 140; t1.value = it.cena.narracao_pt || '';
        t1.oninput = function () { vpEditCena(it.idx, 'narracao_pt', t1.value); };
        g.appendChild(t1);
        const det = vgEl('details', 'vp-det'); det.appendChild(vgEl('summary', null, 'Ver / editar prompt da cena'));
        const t2 = vgEl('textarea', 'vp-ta'); t2.rows = 6; t2.maxLength = 420; t2.value = it.cena.prompt_en || '';
        t2.oninput = function () { vpEditCena(it.idx, 'prompt_en', t2.value); };
        det.appendChild(t2); g.appendChild(det);
      } else {
        g.appendChild(vgEl('div', 'vc-glass-title', 'Continuação da cena ' + it.n));
      }
      if (it.url) {
        const l = vgEl('div', 'vp-label', 'O que acontece depois? (opcional)'); g.appendChild(l);
        const ex = vgEl('input', 'vp-input'); ex.id = 'st-ext-prompt'; ex.placeholder = 'Ex.: a câmera se afasta mostrando o produto inteiro'; ex.maxLength = 200; g.appendChild(ex);
      }
      const row = vgEl('div', 'st-btns');
      if (!it.ext) { const b = vgEl('div', 'st-b' + (parado ? '' : ' off'), '↻ Refazer cena'); b.onclick = function () { stRefazer(it); }; row.appendChild(b); }
      const c = vgEl('div', 'st-b red' + (it.url && parado ? '' : ' off'), 'Continuar ➜'); c.onclick = function () { stContinuar(it); }; row.appendChild(c);
      if (it.url) { const d = vgEl('a', 'st-b', '⬇ Baixar'); d.href = it.url; d.download = 'cena_' + it.n + (it.ext ? '_continuacao' : '') + '.mp4'; row.appendChild(d); }
      g.appendChild(row);
      box.appendChild(g);
    }

    function stRenderBarraImgs() {
      const box = vpEl('st-bar-imgs');
      if (!box) return;
      box.textContent = '';
      (_vp.imagens || []).forEach(function (i) { const im = document.createElement('img'); im.src = i.dataUrl; im.alt = ''; box.appendChild(im); });
      box.style.display = (_vp.imagens && _vp.imagens.length) ? 'flex' : 'none';
    }

    function stRenderBotao() {
      const go = vpEl('st-go'); if (!go) return;
      const tem = !!_vp.plano;
      const txt = (vpEl('st-input').value || '').trim();
      go.textContent = _st.ajustando ? 'Ajustando…' : (!tem ? 'Criar plano ✦' : (txt ? 'Ajustar ✦' : '▶ Gerar vídeo'));
      go.classList.toggle('off', !!(_vp.ocupado || _vp.chatBusy || _st.ajustando || _st.criando || (tem && !txt && _st.emJob)));
      const sug = vpEl('st-sug');
      if (tem && sug.childNodes.length === 0) {
        ['Mais divertido', 'Mais direto', 'Sem pessoas', 'Narração mais forte'].forEach(function (s) {
          const ch = vgEl('div', 'st-chip', s); ch.onclick = function () { if (_vp.chatBusy || _st.ajustando || _st.criando) return; vpEl('st-input').value = s; stEnviar(); }; sug.appendChild(ch);
        });
      }
      if (sug) sug.style.display = tem ? 'flex' : 'none';
    }

    function stCriando(on) {
      _st.criando = on;
      clearInterval(_st.frTimer);
      if (on) {
        let i = 0; _st.frase = ST_FRASES[0];
        _st.frTimer = setInterval(function () { i = Math.min(i + 1, ST_FRASES.length - 1); _st.frase = ST_FRASES[i]; stRenderStage(); }, 4500);
      }
      stRender();
    }

    async function stEnviar() {
      if (_vp.ocupado || _vp.chatBusy || _st.criando) return;
      const inp = vpEl('st-input');
      const txt = (inp.value || '').trim();
      if (!_vp.plano) {
        if (txt) vpEl('vp-instrucoes').value = txt;
        inp.value = '';
        return vpMontarPlano();
      }
      if (!txt) return stGerarTudo();
      inp.value = '';
      _st.ajustando = true;
      stRender();
      try { await vpChatEnviar(txt); vpAutoSalvar(['plano', 'prefs']); } finally { _st.ajustando = false; stRender(); }
    }

    // ── geração no Kaggle ──
    function stGenTexto(texto, pct, comParar) {
      const box = vpEl('st-gen');
      box.style.display = 'block';
      box.textContent = '';
      box.appendChild(vgEl('div', 'vg-status', texto));
      if (pct != null) { const b = vgEl('div', 'vg-bar'); const i = vgEl('div'); i.style.width = pct + '%'; b.appendChild(i); box.appendChild(b); }
      if (comParar) {
        const r = vgEl('div', 'st-btns');
        const p = vgEl('div', 'st-b' + (_st.parando ? ' off' : ''), _st.parando ? 'Parando ao fim da cena atual…' : '■ Parar'); p.onclick = stPararJob; r.appendChild(p); box.appendChild(r);
      }
    }

    function stRenderGen() {
      const box = vpEl('st-gen');
      if (_st.emJob || _st.status) return;
      box.style.display = 'none';
    }

    async function stGerarTudo() {
      if (!_vp.plano) return;
      stDisparar({ kind: 'full' });
    }

    function stRefazer(it) { stDisparar({ kind: 'scene', cena: it.n }); }

    function stContinuar(it) {
      const ex = vpEl('st-ext-prompt');
      stDisparar({ kind: 'extend', cena: it.n, parentJobId: it.jobId, prompt: ex ? ex.value.trim() : '' });
    }

    async function stDisparar(extra) {
      if (_st.emJob) return;
      _st.emJob = true; _st.status = 'enviando';
      stGenTexto('Enviando ao Kaggle…', 3);
      stRender();
      try {
        await vgCarregar();
        if (!_vg.connected) {
          _st.emJob = false; _st.status = null; stRender();
          const box = vpEl('st-gen'); box.style.display = 'block'; box.textContent = '';
          box.appendChild(vgEl('div', 'vg-status', 'Conecte sua conta do Kaggle primeiro, na tela Apps → Servidor de vídeo.'));
          const r = vgEl('div', 'st-btns'); const b = vgEl('div', 'st-b red', 'Abrir Apps'); b.onclick = function () { showAppsScreen(); }; r.appendChild(b); box.appendChild(r);
          return;
        }
        await vpGarantirProjeto();
        const body = Object.assign({ productId: _vp.product.id, plano: { cenas: _vp.plano.cenas }, formato: _vp.formato, projectId: _vp.projectId || undefined }, extra);
        _st.parando = false;
        const d = await vgApi('/jobs', { method: 'POST', body: JSON.stringify(body) });
        _st.jobId = d.id; _st.jobKind = body.kind; _st.jobCena = body.cena || null; _st.inicio = Date.now();
        vpAutoSalvar(['titulo']);
        vpLocalSalvar();
        const n = body.cena;
        if (body.kind === 'full') {
          for (let i = 1; i <= _vp.plano.cenas.length; i++) { stLimparCena(i); _st.cenas[i] = { estado: 'fila', ext: [] }; }
        } else if (body.kind === 'scene') {
          stLimparCena(n); _st.cenas[n] = { estado: 'fila', ext: [] };
        } else {
          const s = _st.cenas[n] || (_st.cenas[n] = { estado: 'pronta', ext: [] });
          s.ext = s.ext || []; s.ext.push({ jobId: d.id, estado: 'fila', url: null });
          _st.sel = 'e' + d.id;
        }
        stRender();
        stPoll(true);
      } catch (e) {
        _st.emJob = false; _st.status = null;
        stGenTexto(e.message);
        stRender();
      }
    }

    function stLimparCena(n) {
      const s = _st.cenas[n];
      if (!s) return;
      if (s.url) { try { URL.revokeObjectURL(s.url); } catch (e) {} }
      (s.ext || []).forEach(function (e) { if (e.url) { try { URL.revokeObjectURL(e.url); } catch (x) {} } });
      delete _st.cenas[n];
    }

    async function stPararJob() {
      if (!_st.jobId || _st.parando) return;
      _st.parando = true;
      try { await vgApi('/jobs/' + _st.jobId + '/stop', { method: 'POST' }); } catch (e) { _st.parando = false; stGenTexto(e.message, null, true); return; }
      stGenTexto('Parando ao fim da cena atual…', null, true);
    }

    function stPoll(primeira) {
      clearTimeout(_st.timer);
      _st.timer = setTimeout(async function () {
        if (!_st.jobId) return;
        try {
          const d = await vgApi('/jobs/' + _st.jobId);
          const j = d.job;
          stAplicar(j);
          const min = Math.floor((Date.now() - _st.inicio) / 60000);
          const prontas = (j.prontas || []).length;
          if (j.status === 'done' || j.status === 'stopped' || j.status === 'error') {
            _st.emJob = false; _st.status = j.status;
            if (j.status === 'error') stGenTexto('Não deu certo: ' + (j.erro || 'erro desconhecido') + ' Você pode tentar de novo.');
            else stGenTexto(j.status === 'stopped' ? 'Geração parada. As cenas prontas continuam aqui.' : 'Pronto! Toque nas cenas para ver, continuar ou refazer.', 100);
            stRender();
            return;
          }
          const atual = (j.cenas || []).find(function (c) { return c.estado === 'gerando'; });
          // estimativa do que falta: só depois que alguma cena terminou, com o tempo real dela
          const tempos = (j.cenas || []).filter(function (c) { return c.estado === 'pronta' && c.seg; }).map(function (c) { return c.seg; });
          let falta = '';
          if (tempos.length && j.total > prontas) {
            const media = tempos.reduce(function (a, b) { return a + b; }, 0) / tempos.length;
            falta = ' · faltam cerca de ' + Math.max(1, Math.round(media * (j.total - prontas) / 60)) + ' min';
          }
          const txt = j.status === 'downloading' ? 'Baixando os clipes…'
            : (atual ? 'Gerando a cena ' + atual.n + (atual.parte && atual.de ? ' (parte ' + atual.parte + ' de ' + atual.de + ')' : '') : 'Preparando o Kaggle' + (j.etapa ? ': ' + j.etapa : '')) + ' · ' + prontas + ' de ' + j.total + ' prontas'
              + ' · rodando há ' + min + ' min' + falta
              + (prontas === 0 && !atual ? '. Ainda não dá para estimar quanto falta; a primeira vez demora mais.' : '');
          stGenTexto(txt, j.status === 'downloading' ? 95 : Math.max(5, Math.round((prontas / Math.max(1, j.total)) * 90)), j.status === 'running' || j.status === 'pushing');
          stRender();
        } catch (e) {
          if (/não encontrada/i.test(e.message || '')) { _st.emJob = false; _st.jobId = null; _st.status = null; stRender(); return; }
        }
        stPoll();
      }, primeira ? 1500 : 5000);
    }

    // traz o andamento do job para os cartões e baixa os clipes que ficaram prontos
    function stAplicar(j) {
      const prontas = j.prontas || [];
      const estadoDe = function (n) {
        if (prontas.indexOf(n) >= 0) return 'pronta';
        const c = (j.cenas || []).find(function (x) { return x.n === n; });
        return c ? c.estado : 'fila';
      };
      const falhou = (j.status === 'error'), parou = (j.status === 'stopped');
      const fechar = function (est) { return est === 'pronta' ? est : (falhou ? 'erro' : (parou ? 'vazio' : est)); };
      if (j.kind === 'full') {
        for (let n = 1; n <= j.total; n++) {
          const s = _st.cenas[n] || (_st.cenas[n] = { estado: 'fila', ext: [] });
          const est = estadoDe(n);
          if (est === 'pronta' && !s.url) stBaixar(j.id, n, function (url) { s.url = url; s.jobId = j.id; s.num = n; s.estado = 'pronta'; stRender(); });
          else if (!s.url) s.estado = fechar(est);
        }
      } else if (j.kind === 'scene') {
        const n = j.sceneN, s = _st.cenas[n] || (_st.cenas[n] = { estado: 'fila', ext: [] });
        const est = estadoDe(n);
        if (est === 'pronta' && !s.url) stBaixar(j.id, n, function (url) { s.url = url; s.jobId = j.id; s.num = n; s.estado = 'pronta'; stRender(); });
        else if (!s.url) s.estado = fechar(est);
      } else {
        const s = _st.cenas[j.sceneN]; if (!s) return;
        const e = (s.ext || []).find(function (x) { return x.jobId === j.id; }); if (!e) return;
        const est = estadoDe(1);
        if (est === 'pronta' && !e.url) stBaixar(j.id, 1, function (url) { e.url = url; e.estado = 'pronta'; stRender(); });
        else if (!e.url) e.estado = fechar(est);
      }
    }

    async function stBaixar(jobId, num, aoTerminar) {
      const k = jobId + ':' + num;
      if (_st.baixando[k]) return;
      _st.baixando[k] = true;
      try {
        const res = await fetch(API + '/api/videogen/jobs/' + jobId + '/clips/' + num, { headers: { 'Authorization': 'Bearer ' + SESSION.token } });
        if (!res.ok) throw new Error('clipe indisponível');
        aoTerminar(URL.createObjectURL(await res.blob()));
      } catch (e) { delete _st.baixando[k]; }
    }

    // ── prévia: toca as cenas em sequência com a narração em legenda ──
    function stParar() {
      _st.play = null;
      const vid = vpEl('st-video'); if (vid) { vid.onended = null; }
      const cap = vpEl('st-cap'); if (cap) cap.style.display = 'none';
    }

    function stAssistir() {
      if (_st.play) { stParar(); stRender(); return; }
      const lista = stItens().filter(function (x) { return x.url; });
      if (!lista.length) return;
      _st.play = { i: 0 };
      const vid = vpEl('st-video'), cap = vpEl('st-cap');
      const tocar = function () {
        if (!_st.play) return;
        const it = lista[_st.play.i];
        if (!it) { stParar(); stRender(); return; }
        _st.sel = it.key;
        stRenderBoard(); stRenderDetalhe();
        vpEl('st-img').style.display = 'none'; vpEl('st-over').style.display = 'none';
        vid.src = it.url; vid.setAttribute('data-src', it.url); vid.style.display = '';
        const fala = !it.ext ? (it.cena.narracao_pt || '') : '';
        cap.textContent = fala; cap.style.display = fala ? 'block' : 'none';
        vid.onended = function () { if (_st.play) { _st.play.i += 1; tocar(); } };
        vid.play().catch(function () {});
      };
      vpEl('st-play').textContent = '■ Parar prévia';
      tocar();
    }

    window.addEventListener('resize', function () { if (_vp.view === 'estudio') stRenderStage(); });

    // ═══════════════════════════════════════════════════════════════
    // HISTÓRICO DE TRABALHOS (cartões na tela do link) + salvamento automático
    // Backend: /api/videoprojects
    // ═══════════════════════════════════════════════════════════════
    let _hist = { lista: [], erro: null, timer: null, apagar: null, apagarTimer: null, salvarTimer: null, sujo: {} };
    const HIST_ROTULO = { tentativa: 'Sem plano', plano: 'Plano pronto', gerando: 'Gerando…', pronto: 'Pronto', parado: 'Parado', erro: 'Erro', expirado: 'Vídeo expirado' };

    async function vprApi(path, opts) {
      if (!SESSION || !SESSION.token) throw new Error('Sua sessão expirou. Entre de novo.');
      const res = await fetch(API + '/api/videoprojects' + path, Object.assign({
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + SESSION.token }
      }, opts || {}));
      let data = {};
      try { data = await res.json(); } catch (e) {}
      if (res.status === 401) throw new Error('Sua sessão expirou. Entre de novo.');
      if (!res.ok) throw new Error(data.error || ('Erro ' + res.status));
      return data;
    }

    function vpHaQuanto(iso) {
      const t = iso ? Date.parse(iso) : NaN;
      if (isNaN(t)) return '';
      const min = Math.max(0, Math.round((Date.now() - t) / 60000));
      if (min < 1) return 'agora';
      if (min < 60) return 'há ' + min + ' min';
      if (min < 1440) return 'há ' + Math.round(min / 60) + ' h';
      return 'há ' + Math.round(min / 1440) + ' d';
    }

    async function vpHistCarregar() {
      clearTimeout(_hist.timer);
      try {
        const d = await vprApi('/');
        _hist.lista = d.projetos || [];
        _hist.erro = null;
      } catch (e) { _hist.erro = e.message || 'erro desconhecido'; }
      vpHistRender();
      if (_vp.view === 'link' && _hist.lista.some(function (p) { return p.status === 'gerando'; })) {
        _hist.timer = setTimeout(vpHistCarregar, 8000);
      }
    }

    function vpHistRender() {
      const box = vpEl('vp-hist');
      if (!box) return;
      box.textContent = '';
      const lista = _hist.lista.slice().sort(function (a, b) { return (b.status === 'gerando') - (a.status === 'gerando'); });
      const local = vpLocalLer();
      const localSo = local && !lista.some(function (p) { return p.id === local.projectId; });
      if (!lista.length && !localSo && !_hist.erro) { box.style.display = 'none'; return; }
      box.style.display = 'block';
      box.appendChild(vgEl('div', 'hs-titulo', 'Seus últimos trabalhos'));
      if (_hist.erro) {
        const er = vgEl('div', 'vg-box', 'Não consegui carregar o histórico: ' + _hist.erro + ' · toque para tentar de novo');
        er.style.cssText = 'margin-bottom:10px;font-size:12.5px;cursor:pointer;'; er.onclick = vpHistCarregar; box.appendChild(er);
      }
      if (localSo) {
        const card = vgEl('div', 'hs-card');
        card.onclick = vpLocalRestaurar;
        const im = document.createElement('img'); im.className = 'hs-thumb'; im.alt = '';
        if (local.product && local.product.imageUrl && /^https:\/\//i.test(local.product.imageUrl)) im.src = local.product.imageUrl;
        card.appendChild(im);
        const info = vgEl('div', 'hs-info');
        info.appendChild(vgEl('div', 'hs-nome', (local.product && local.product.name) || 'Produto'));
        const sub = vgEl('div', 'hs-sub');
        sub.appendChild(vgEl('span', 'hs-chip' + (local.jobId ? ' gerando' : ''), local.jobId ? 'Continuar de onde parou' : (local.plano ? 'Plano pronto' : 'Sem plano')));
        const q = vpHaQuanto(local.ts ? new Date(local.ts).toISOString() : null);
        if (q) sub.appendChild(vgEl('span', null, q));
        info.appendChild(sub); card.appendChild(info);
        const x = vgEl('div', 'hs-x' + (_hist.apagar === 'local' ? ' sure' : ''), _hist.apagar === 'local' ? 'Apagar?' : '✕');
        x.onclick = function (ev) {
          ev.stopPropagation();
          if (_hist.apagar !== 'local') { _hist.apagar = 'local'; vpHistRender(); clearTimeout(_hist.apagarTimer); _hist.apagarTimer = setTimeout(function () { _hist.apagar = null; vpHistRender(); }, 4000); return; }
          _hist.apagar = null; try { localStorage.removeItem('wa_vp_ultimo'); } catch (e2) {} vpHistRender();
        };
        card.appendChild(x); box.appendChild(card);
      }
      lista.forEach(function (p) {
        const card = vgEl('div', 'hs-card' + (p.status === 'gerando' ? ' gerando' : ''));
        card.onclick = function () { vpAbrirProjeto(p.id); };
        const im = document.createElement('img'); im.className = 'hs-thumb'; im.alt = '';
        if (p.produto && p.produto.imageUrl && /^https:\/\//i.test(p.produto.imageUrl)) im.src = p.produto.imageUrl;
        card.appendChild(im);
        const info = vgEl('div', 'hs-info');
        info.appendChild(vgEl('div', 'hs-nome', p.titulo || 'Produto'));
        const sub = vgEl('div', 'hs-sub');
        let rot = HIST_ROTULO[p.status] || p.status;
        if (p.status === 'gerando' && p.total) rot = 'Gerando ' + p.prontas + ' de ' + p.total;
        sub.appendChild(vgEl('span', 'hs-chip ' + p.status, rot));
        const resto = [p.nCenas ? p.nCenas + (p.nCenas === 1 ? ' cena' : ' cenas') : '', vpHaQuanto(p.atualizadoEm)].filter(Boolean).join(' · ');
        if (resto) sub.appendChild(vgEl('span', null, resto));
        info.appendChild(sub);
        card.appendChild(info);
        const sure = _hist.apagar === p.id;
        const x = vgEl('div', 'hs-x' + (sure ? ' sure' : ''), sure ? 'Apagar?' : '✕');
        x.onclick = function (ev) { ev.stopPropagation(); vpHistApagar(p.id); };
        card.appendChild(x);
        box.appendChild(card);
      });
    }

    async function vpHistApagar(id) {
      if (_hist.apagar !== id) {
        _hist.apagar = id; vpHistRender();
        clearTimeout(_hist.apagarTimer);
        _hist.apagarTimer = setTimeout(function () { _hist.apagar = null; vpHistRender(); }, 4000);
        return;
      }
      _hist.apagar = null;
      try { await vprApi('/' + id, { method: 'DELETE' }); } catch (e) { vpMsg(e.message); }
      if (_vp.projectId === id) _vp.projectId = null;
      vpHistCarregar();
    }

    async function vpCriarProjeto(link) {
      try {
        const d = await vprApi('/', { method: 'POST', body: JSON.stringify({ produto: _vp.product, link: link || '', titulo: (_vp.product && _vp.product.name) || '', formato: _vp.formato, imagens: [] }) });
        _vp.projectId = d.id;
        vpLocalSalvar();
      } catch (e) { vpMsg('O histórico não foi salvo no servidor: ' + e.message); vpLocalSalvar(); }
    }

    async function vpGarantirProjeto() {
      if (!_vp.projectId && _vp.product) await vpCriarProjeto((vpEl('vp-link').value || '').trim());
    }

    // salva só o que mudou, 1,5 s depois da última mudança
    function vpAutoSalvar(campos) {
      vpLocalSalvar();
      if (!_vp.projectId) return;
      (campos || []).forEach(function (c) { _hist.sujo[c] = true; });
      clearTimeout(_hist.salvarTimer);
      _hist.salvarTimer = setTimeout(vpSalvarAgora, 1500);
    }

    async function vpSalvarAgora() {
      const id = _vp.projectId;
      if (!id) return;
      const campos = Object.keys(_hist.sujo);
      _hist.sujo = {};
      if (!campos.length) return;
      const fonte = {
        plano: function () { return _vp.plano; }, prefs: function () { return _vp.prefs; },
        instrucoes: function () { return vpEl('vp-instrucoes').value; }, formato: function () { return _vp.formato; },
        imagens: function () { return _vp.imagens; }, produto: function () { return _vp.product; },
        link: function () { return vpEl('vp-link').value; }, titulo: function () { return (_vp.product && _vp.product.name) || ''; }
      };
      const body = {};
      campos.forEach(function (c) { if (fonte[c]) body[c] = fonte[c](); });
      try { await vprApi('/' + id, { method: 'PUT', body: JSON.stringify(body) }); }
      catch (e) { campos.forEach(function (c) { _hist.sujo[c] = true; }); }
    }

    // reconstrói os cartões das cenas a partir das gerações salvas
    function stRetomar(jobs) {
      const st = stNovo();
      const cenas = st.cenas;
      (jobs || []).forEach(function (j) {
        const ativo = ['pushing', 'running', 'downloading'].indexOf(j.status) >= 0;
        const prontas = j.prontas || [];
        const estadoDe = function (n) {
          if (prontas.indexOf(n) >= 0) return 'pronta';
          if (ativo) { const c = (j.cenas || []).find(function (x) { return x.n === n; }); return c ? c.estado : 'fila'; }
          return j.status === 'error' ? 'erro' : 'vazio';
        };
        if (j.kind === 'full') {
          Object.keys(cenas).forEach(function (k) { delete cenas[k]; });
          for (let n = 1; n <= j.total; n++) cenas[n] = { estado: estadoDe(n), ext: [], jobId: j.id, num: n };
        } else if (j.kind === 'scene') {
          cenas[j.sceneN] = { estado: estadoDe(j.sceneN), ext: [], jobId: j.id, num: j.sceneN };
        } else {
          const s = cenas[j.sceneN] || (cenas[j.sceneN] = { estado: 'vazio', ext: [] });
          s.ext.push({ jobId: j.id, estado: estadoDe(1), url: null });
        }
      });
      _st = st;
      Object.keys(cenas).forEach(function (n) {
        const s = cenas[n];
        if (s.estado === 'pronta') stBaixar(s.jobId, s.num, function (url) { s.url = url; stRender(); });
        s.ext.forEach(function (e) { if (e.estado === 'pronta') stBaixar(e.jobId, 1, function (url) { e.url = url; stRender(); }); });
      });
      const ultimo = (jobs || [])[(jobs || []).length - 1];
      if (!ultimo) return;
      if (['pushing', 'running', 'downloading'].indexOf(ultimo.status) >= 0) {
        _st.jobId = ultimo.id; _st.jobKind = ultimo.kind; _st.jobCena = ultimo.sceneN; _st.emJob = true;
        _st.inicio = ultimo.criadoEm ? Date.parse(ultimo.criadoEm) : Date.now();
        _st.status = 'enviando';
        stPoll(true);
      } else if (ultimo.status === 'error') {
        _st.status = 'error';
        _st.aviso = 'Na última tentativa não deu certo: ' + (ultimo.erro || 'erro desconhecido') + ' Você pode tentar de novo.';
      } else if (ultimo.status === 'stopped') {
        _st.status = 'stopped'; _st.aviso = 'A última geração foi parada.';
      } else if (ultimo.status === 'done' && !(ultimo.prontas || []).length) {
        _st.status = 'expirado'; _st.aviso = 'Os vídeos desta geração não estão mais no servidor. Toque em “▶ Gerar vídeo” para criar de novo.';
      }
    }

    // ── Cópia no próprio celular: "continuar de onde parou" mesmo se o servidor falhar ──
    function vpLocalLer() {
      try { const s = JSON.parse(localStorage.getItem('wa_vp_ultimo') || 'null'); return s && s.product ? s : null; } catch (e) { return null; }
    }

    function vpLocalSalvar() {
      if (!_vp.product) return;
      try {
        let prod = _vp.product;
        if (JSON.stringify(prod).length > 20000) prod = { id: prod.id, name: prod.name, imageUrl: prod.imageUrl };
        localStorage.setItem('wa_vp_ultimo', JSON.stringify({
          projectId: _vp.projectId, product: prod, link: (vpEl('vp-link').value || '').trim(), formato: _vp.formato,
          plano: _vp.plano, instrucoes: vpEl('vp-instrucoes') ? vpEl('vp-instrucoes').value : '', jobId: _st.jobId || null, ts: Date.now()
        }));
      } catch (e) { /* sem espaço: segue só com o servidor */ }
    }

    async function vpLocalRestaurar() {
      const s = vpLocalLer();
      if (!s || _vp.ocupado) return;
      if (s.projectId) {
        await vpAbrirProjeto(s.projectId);
        if (_vp.product && _vp.projectId === s.projectId) return; // o servidor tinha o trabalho
      }
      _vp.projectId = s.projectId || null; _vp.product = s.product; _vp.plano = s.plano || null; _vp.chat = [];
      _vp.favSel = null; _vp.modelo = null; _vp.imagens = []; _vp.formato = s.formato || _vp.formato;
      vpEl('vp-link').value = s.link || '';
      _st = stNovo();
      await vpCarregarDefaults();
      vpEl('vp-instrucoes').value = s.instrucoes || '';
      vpRenderProduto(); vpRenderPrefs();
      if (_vp.plano) { vpRenderPlano(); vpChatRender(); }
      vpMostrar('estudio');
      if (s.jobId) {
        _st.jobId = s.jobId; _st.emJob = true; _st.inicio = Date.now(); _st.status = 'enviando';
        stGenTexto('Retomando o acompanhamento da geração…', 5, true);
        stPoll(true);
      }
    }

    async function vpAbrirProjeto(id) {
      if (_vp.ocupado) return;
      _vp.ocupado = true;
      try {
        const d = await vprApi('/' + id);
        const p = d.projeto;
        if (!p.produto) throw new Error('Este trabalho não tem produto salvo.');
        _vp.projectId = p.id; _vp.product = p.produto; _vp.plano = p.plano || null; _vp.chat = [];
        _vp.favSel = null; _vp.modelo = null; _vp.imagens = p.imagens || []; _vp.formato = p.formato;
        vpEl('vp-link').value = p.link || '';
        await vpCarregarDefaults();
        if (p.prefs) _vp.prefs = Object.assign({}, _vp.prefs || {}, p.prefs);
        vpEl('vp-instrucoes').value = p.instrucoes || '';
        stRetomar(p.jobs);
        _st.sel = 's1';
        vpRenderProduto(); vpRenderPrefs();
        if (_vp.plano) { vpRenderPlano(); vpChatRender(); }
        vpMostrar('estudio');
        if (_st.aviso) stGenTexto(_st.aviso);
        else if (_st.emJob) stGenTexto('Retomando o acompanhamento da geração…', 5, true);
        vpCarregarFavoritos();
      } catch (e) {
        vpMsg(e.message);
      } finally {
        _vp.ocupado = false;
        if (_vp.view === 'estudio') stRender();
      }
    }

    function vpPick(el) {
      const row = el.parentElement;
      let v = el.dataset.value;
      if (row.dataset.num) v = parseInt(v, 10);
      _vp.prefs[row.dataset.key] = v;
      vpRenderPrefs();
    }

    function vpToggle(el) {
      const k = el.dataset.key;
      _vp.prefs[k] = !_vp.prefs[k];
      vpRenderPrefs();
    }

    function vpRenderPrefs() {
      const p = _vp.prefs;
      if (!p) return;
      document.querySelectorAll('#vp-v-prefs [data-key]').forEach(el => {
        const k = el.dataset.key;
        if (el.classList.contains('vc-chip-row')) {
          const v = String(p[k]);
          el.querySelectorAll('.vc-chip').forEach(c => c.classList.toggle('active', c.dataset.value === v));
        } else if (el.classList.contains('vc-toggle')) {
          el.classList.toggle('on', !!p[k]);
        }
      });
      vpEl('vp-bloco-pessoa').style.display = p.presenca_humana === 'sem_humano' ? 'none' : 'block';
      vpEl('vp-bloco-voz').style.display = p.narracao_modo === 'nenhuma' ? 'none' : 'block';
      vpEl('vp-musica-aviso').style.display = p.musica ? 'block' : 'none';
      vpEl('vp-total').textContent = p.n_cenas + (p.n_cenas === 1 ? ' cena' : ' cenas') + ' · cerca de ' + (p.n_cenas * ((_vp.formato && _vp.formato.segundos) || 8)) + ' segundos';
    }

    function vpIniciarCarregando() {
      const frases = ['Lendo o produto…', 'Pensando nas cenas…', 'Escrevendo os prompts…', 'Ajustando a narração…', 'Quase pronto…'];
      let i = 0;
      const el = vpEl('vp-loading-txt');
      el.textContent = frases[0];
      clearInterval(_vp.timer);
      _vp.timer = setInterval(() => { i = Math.min(i + 1, frases.length - 1); el.textContent = frases[i]; }, 4500);
    }

    async function vpMontarPlano() {
      if (_vp.ocupado || !_vp.product) return;
      _vp.ocupado = true;
      vpMsg('');
      const doEstudio = _vp.view === 'estudio';
      const body = {
        formato: _vp.formato,
        productId: _vp.product.id,
        subAccountId: _activeSubAccount ? _activeSubAccount.id : undefined,
        preferencias: _vp.prefs,
        instrucoes: (vpEl('vp-instrucoes').value || '').trim()
      };
      if (_vp.modelo) body.modelo = _vp.modelo;
      if (_vp.imagens.length) body.imagens = _vp.imagens.map(function (i) { return { papel: i.papel }; });
      if (doEstudio) { stCriando(true); } else { vpMostrar('loading'); vpIniciarCarregando(); }
      try {
        const d = await vpApi('/plan', { method: 'POST', body: JSON.stringify(body) });
        _vp.plano = d.plano;
        _vp.chat = [];
        Object.keys(_st.cenas).forEach(function (k) { stLimparCena(k); });
        _st.cenas = {}; _st.sel = 's1'; _st.status = null; _st.erro = null;
        const gbox = vpEl('st-gen'); if (gbox) gbox.style.display = 'none';
        vpRenderPlano();
        vpChatRender();
        vpMostrar('estudio');
        vpGarantirProjeto().then(function () { vpAutoSalvar(['plano', 'prefs', 'instrucoes', 'formato', 'imagens', 'produto', 'link']); });
      } catch (e) {
        vpMostrar(doEstudio ? 'estudio' : 'prefs');
        vpMsg(e.message);
      } finally {
        clearInterval(_vp.timer);
        _vp.ocupado = false;
        stCriando(false);
      }
    }

    function vpRenderPlano() {
      const p = _vp.plano;
      if (!p) return;
      vpChatRender();
      vpEl('vp-entendimento').textContent = p.entendimento || 'Plano pronto.';
      const modo = p.narracao ? p.narracao.modo : 'nenhuma';
      vpEl('vp-resumo').textContent = p.cenas.length + (p.cenas.length === 1 ? ' cena' : ' cenas') + ' · cerca de ' +
        p.duracao_total_s + ' s · ' + (VP_ROTULO_NARRACAO[modo] || '');
      const al = vpEl('vp-alerta');
      if (p.alerta) { al.textContent = '⚠️ ' + p.alerta; al.style.display = 'block'; } else { al.style.display = 'none'; }
      const av = vpEl('vp-avisos');
      av.textContent = '';
      (p.avisos || []).forEach(t => {
        const d = document.createElement('div'); d.className = 'vp-hint'; d.textContent = 'ℹ️ ' + t; av.appendChild(d);
      });
      vpEl('vp-btn-narr').style.display = modo === 'nenhuma' ? 'none' : 'flex';

      const ultima = p.cenas.length - 1;
      vpEl('vp-cenas').innerHTML = p.cenas.map((c, i) => {
        const mostraNarr = modo !== 'nenhuma' && (modo !== 'so_final' || i === ultima);
        return '<div class="vc-glass">' +
          '<div class="vc-glass-title">Cena ' + c.n + ' · ' + escapeHtml(VP_TIPO[c.tipo] || '') + ' · ' + c.segundos + ' s</div>' +
          (mostraNarr
            ? '<div class="vp-label" style="margin-top:0;">🎙️ Narração</div>' +
              '<textarea class="vp-ta" rows="2" maxlength="140" oninput="vpEditCena(' + i + ',\'narracao_pt\',this.value)">' + escapeHtml(c.narracao_pt) + '</textarea>'
            : '') +
          '<details class="vp-det"><summary>Ver / editar prompt da cena</summary>' +
          '<textarea class="vp-ta" rows="6" maxlength="420" oninput="vpEditCena(' + i + ',\'prompt_en\',this.value)">' + escapeHtml(c.prompt_en) + '</textarea></details>' +
          '</div>';
      }).join('');
      if (_vp.view === 'estudio') stRender();
    }

    function vpEditCena(i, campo, valor) {
      if (_vp.plano && _vp.plano.cenas[i]) _vp.plano.cenas[i][campo] = valor;
      vpAutoSalvar(['plano']);
    }


    // ── Chat de ajuste do plano ──
    const VP_BOAS_VINDAS = 'Quer mudar alguma coisa? É só me dizer, por exemplo: “troca a mulher por um homem”, “deixa mais divertido” ou “faz com 3 cenas”.';

    function vpChatRender() {
      const box = vpEl('vp-chat-msgs');
      if (!box) return;
      box.textContent = '';
      const add = (cls, txt) => { const d = document.createElement('div'); d.className = cls; d.textContent = txt; box.appendChild(d); return d; };
      add('vp-bub ia', VP_BOAS_VINDAS);
      _vp.chat.forEach(m => {
        if (m.role === 'user') add('vp-bub eu', m.text);
        else if (m.role === 'assistant') add('vp-bub ia', m.text);
        else if (m.role === 'tag') add('vp-tag', m.text);
        else if (m.role === 'erro') add('vp-bub erro', m.text);
      });
      if (_vp.chatBusy) {
        const d = document.createElement('div'); d.className = 'vp-bub ia';
        d.innerHTML = '<span class="vp-pontos"><i></i><i></i><i></i></span>';
        box.appendChild(d);
      }
      const bt = vpEl('vp-chat-send');
      if (bt) bt.disabled = _vp.chatBusy;
      box.scrollTop = box.scrollHeight;
    }

    function vpChatSugerir(el) { vpChatEnviar(el.dataset.msg); }

    async function vpChatEnviar(textoForcado) {
      if (_vp.chatBusy || !_vp.plano || !_vp.product) return;
      const input = vpEl('vp-chat-input');
      const msg = String(textoForcado || input.value || '').trim();
      if (!msg) return;
      input.value = '';
      // só as mensagens trocadas com a IA vão como histórico (sem avisos e erros)
      const historico = _vp.chat.filter(m => m.role === 'user' || m.role === 'assistant').slice(-8)
        .map(m => ({ role: m.role, text: m.text }));
      _vp.chat.push({ role: 'user', text: msg });
      _vp.chatBusy = true;
      vpChatRender();
      try {
        const d = await vpApi('/chat', {
          method: 'POST',
          body: JSON.stringify({
            productId: _vp.product.id,
            subAccountId: _activeSubAccount ? _activeSubAccount.id : undefined,
            preferencias: _vp.prefs,
            instrucoes: (vpEl('vp-instrucoes').value || '').trim(),
            planoAtual: { cenas: _vp.plano.cenas },
            historico: historico,
            mensagem: msg
          })
        });
        _vp.chat.push({ role: 'assistant', text: d.resposta });
        if (d.preferencias) { _vp.prefs = Object.assign({}, _vp.prefs, d.preferencias); vpRenderPrefs(); }
        if (d.plano) {
          _vp.plano = d.plano;
          vpRenderPlano();
          _vp.chat.push({ role: 'tag', text: '✓ Plano atualizado' });
        }
      } catch (e) {
        _vp.chat.push({ role: 'erro', text: e.message });
      } finally {
        _vp.chatBusy = false;
        vpChatRender();
      }
    }


    // ── Favoritos (até 3 modelos por sub-conta) ──
    function vpSubId() { return _activeSubAccount ? _activeSubAccount.id : null; }

    async function vpCarregarFavoritos() {
      try {
        try { await _ensureSubAccounts(); } catch (e) {}
        const id = vpSubId();
        if (!id) { _vp.favs = []; }
        else {
          const d = await vpApi('/favorites?subAccountId=' + encodeURIComponent(id));
          _vp.favs = d.favoritos || [];
        }
      } catch (e) { _vp.favs = []; }
      vpRenderFavs();
    }

    function vpRenderFavs() {
      const card = vpEl('vp-favs-card');
      if (!card) return;
      card.style.display = _vp.favs.length ? 'block' : 'none';
      const row = vpEl('vp-favs');
      row.textContent = '';
      const chip = (rotulo, ativo, fn) => {
        const c = document.createElement('div');
        c.className = 'vc-chip' + (ativo ? ' active' : '');
        c.textContent = rotulo; c.onclick = fn; row.appendChild(c);
      };
      chip('Nenhum', !_vp.favSel, () => vpFavAplicar(null));
      _vp.favs.forEach(f => chip((f.isDefault ? '★ ' : '') + f.nome, f.id === _vp.favSel, () => vpFavAplicar(f.id)));
      const sel = _vp.favs.find(f => f.id === _vp.favSel);
      const info = vpEl('vp-fav-info');
      if (sel) { info.textContent = 'Favorito aplicado: ' + sel.nome + '. Pode editar tudo antes de montar o plano.'; info.style.display = 'block'; }
      else { info.style.display = 'none'; }
      vpRenderFavGerenciar();
    }

    function vpFavAplicar(id) {
      if (id == null) { _vp.favSel = null; _vp.modelo = null; vpRenderFavs(); return; }
      const f = _vp.favs.find(x => x.id === id);
      if (!f) return;
      _vp.favSel = f.id;
      _vp.modelo = f.modelo || null;
      if (f.preferencias) _vp.prefs = Object.assign({}, _vp.prefs || VP_PADRAO, f.preferencias);
      vpEl('vp-instrucoes').value = f.instrucoes || '';
      vpRenderPrefs();
      vpRenderFavs();
    }

    function vpFavGerenciar() {
      _vp.favManage = !_vp.favManage;
      _vp.favApagar = null;
      vpRenderFavGerenciar();
    }

    function vpRenderFavGerenciar() {
      const box = vpEl('vp-fav-gerenciar');
      if (!box) return;
      box.style.display = _vp.favManage ? 'block' : 'none';
      box.textContent = '';
      if (!_vp.favManage) return;
      _vp.favs.forEach(f => {
        const r = document.createElement('div'); r.className = 'vp-fav-row';
        const n = document.createElement('div'); n.className = 'vp-fav-nome'; n.textContent = f.nome; r.appendChild(n);
        const pad = document.createElement('button'); pad.className = 'vp-mini' + (f.isDefault ? ' on' : '');
        pad.textContent = f.isDefault ? '★ Padrão' : 'Tornar padrão';
        pad.onclick = () => vpFavPadrao(f.id, !f.isDefault); r.appendChild(pad);
        const del = document.createElement('button'); del.className = 'vp-mini del';
        del.textContent = _vp.favApagar === f.id ? 'Confirmar?' : 'Apagar';
        del.onclick = () => vpFavApagar(f.id); r.appendChild(del);
        box.appendChild(r);
      });
    }

    async function vpFavPadrao(id, valor) {
      try {
        const d = await vpApi('/favorites/' + id, { method: 'PATCH', body: JSON.stringify({ isDefault: valor, subAccountId: vpSubId() || undefined }) });
        _vp.favs = d.favoritos || _vp.favs;
        vpRenderFavs();
      } catch (e) { vpMsg(e.message); }
    }

    async function vpFavApagar(id) {
      if (_vp.favApagar !== id) {           // primeiro toque pede confirmação
        _vp.favApagar = id; vpRenderFavGerenciar();
        setTimeout(() => { if (_vp.favApagar === id) { _vp.favApagar = null; vpRenderFavGerenciar(); } }, 3500);
        return;
      }
      try {
        const q = vpSubId() ? ('?subAccountId=' + encodeURIComponent(vpSubId())) : '';
        const d = await vpApi('/favorites/' + id + q, { method: 'DELETE' });
        _vp.favs = d.favoritos || [];
        if (_vp.favSel === id) { _vp.favSel = null; _vp.modelo = null; }
        _vp.favApagar = null;
        vpRenderFavs();
      } catch (e) { vpMsg(e.message); }
    }

    function vpFavAbrirForm() {
      const form = vpEl('vp-fav-form');
      if (form.style.display === 'block') { form.style.display = 'none'; return; }
      if (_vp.favs.length >= 3) { vpMsg('Você já tem 3 favoritos. Apague um em “Gerenciar”, na tela de preferências, para salvar outro.'); return; }
      form.style.display = 'block';
      vpEl('vp-fav-nome').focus();
    }

    async function vpFavSalvar() {
      if (!_vp.plano) return;
      const nome = (vpEl('vp-fav-nome').value || '').trim();
      if (nome.length < 2) { vpMsg('Dê um nome ao favorito (mínimo 2 letras).'); return; }
      const bt = vpEl('vp-fav-salvar');
      bt.disabled = true;
      try {
        await vpApi('/favorites', {
          method: 'POST',
          body: JSON.stringify({
            subAccountId: vpSubId() || undefined,
            nome: nome,
            preferencias: _vp.prefs,
            instrucoes: (vpEl('vp-instrucoes').value || '').trim(),
            modelo: { cenas: _vp.plano.cenas }
          })
        });
        vpEl('vp-fav-nome').value = '';
        vpEl('vp-fav-form').style.display = 'none';
        await vpCarregarFavoritos();
        vpMsg('Favorito salvo ✓ Ele aparece na tela de preferências.', true);
        try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) {}
      } catch (e) {
        vpMsg(e.message);
      } finally { bt.disabled = false; }
    }

    async function vpCopiar(tipo, btn) {
      const p = _vp.plano;
      if (!p) return;
      let texto;
      if (tipo === 'prompts') {
        texto = p.cenas.map(c => 'CENA ' + c.n + ' (' + c.segundos + 's)\n' + c.prompt_en).join('\n\n');
      } else {
        texto = p.cenas.map(c => (c.narracao_pt || '').trim()).filter(Boolean).join('\n');
      }
      let ok = false;
      try { await navigator.clipboard.writeText(texto); ok = true; } catch (e) {
        try {
          const ta = document.createElement('textarea');
          ta.value = texto; ta.style.position = 'fixed'; ta.style.opacity = '0';
          document.body.appendChild(ta); ta.select();
          ok = document.execCommand('copy');
          document.body.removeChild(ta);
        } catch (e2) {}
      }
      const original = btn.textContent;
      btn.textContent = ok ? 'Copiado ✓' : 'Não consegui copiar';
      setTimeout(() => { btn.textContent = original; }, 1800);
    }
