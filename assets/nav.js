/* Shared nav for all U language pages.
   - Creates nav if not present
   - Always adds mobile panel if missing
   Updated: consistent with index.html canonical nav */
(function(){
  // Create nav if missing:
  if(!document.getElementById('topnav')){
    var nav=document.createElement('nav');
    nav.className='nav';nav.id='topnav';
    nav.innerHTML='<div class="wrap nav-in">'
      +'<a class="brand" href="index.html"><img src="assets/u-logo.png" alt="U" width="27" height="27"></a>'
      +'<div class="nav-desk">'
      +'<div class="nav-dd"><a class="nl" href="index.html">Learn <span class="caret">▾</span></a>'
      +'<div class="dd-menu"><a href="index.html">Overview</a><a href="introduction.html">Introduction</a><a href="learn.html">Tutorial</a><a href="snippets.html">Snippets</a><a href="languages.html">vs Other Languages</a></div></div>'
      +'<div class="nav-dd"><a class="nl" href="editor.html">Build <span class="caret">▾</span></a>'
      +'<div class="dd-menu"><a href="editor.html">Editor</a><a href="playground.html">Playground</a><a href="api.html">Compiler API</a></div></div>'
      +'<div class="nav-dd"><a class="nl" href="u_language.html">Docs <span class="caret">▾</span></a>'
      +'<div class="dd-menu"><a href="u_language.html">Spec</a><a href="Formats.html">Formats</a><a href="Dataframe.html">Dataframe</a><a href="Python.html">Python</a><a href="AI.html">AI</a><a href="Library.html">Library</a><a href="u-keyword.html">u keyword</a><a href="FEATURE_MATRIX.html">Status</a></div></div>'
      +'<div class="nav-dd"><a class="nl" href="server.html">Platform <span class="caret">▾</span></a>'
      +'<div class="dd-menu"><a href="server.html">Server</a><a href="transpile.html">About Transpilation</a><a href="web.html">Web</a></div></div>'
      +'<div class="nav-dd"><a class="nl" href="ULanguage.html">Safebox <span class="caret">▾</span></a>'
      +'<div class="dd-menu"><a href="ULanguage.html">Why U</a><a href="analysis.html">Analysis Engine</a><a href="comparison.html">Comparison</a><a href="possibilities.html">Possibilities</a></div></div>'
      +'</div>'
      +'<div class="nav-mob">'
      +'<a href="playground.html" class="mob-icon" title="Playground"><svg width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z"/></svg></a>'
      +'<a href="learn.html" class="mob-icon" title="Learn"><svg width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M2 3h6a4 4 0 014 4v14a3 3 0 00-3-3H2z"/><path d="M22 3h-6a4 4 0 00-4 4v14a3 3 0 013-3h7z"/></svg></a>'
      +'<a href="u_language.html" class="mob-icon" title="Docs"><svg width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8m8 4H8m2-8H8"/></svg></a>'
      +'<button class="mob-icon mob-menu-btn" id="mobMenuBtn" aria-label="Menu"><svg width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M3 12h18M3 6h18M3 18h18"/></svg></button>'
      +'</div></div>';
    document.body.insertBefore(nav,document.body.firstChild);
  }

  // Always add mobile panel if missing:
  if(!document.getElementById('mobPanel')){
    var panel=document.createElement('div');
    panel.className='mob-panel';panel.id='mobPanel';
    panel.innerHTML='<div class="mob-panel-head"><span>Menu</span><button class="mob-close" id="mobClose" aria-label="Close">✕</button></div>'
      +'<div class="mob-section"><div class="mob-section-title">Learn</div>'
      +'<a href="index.html">Overview</a><a href="introduction.html">Introduction</a><a href="learn.html">Tutorial</a><a href="snippets.html">Snippets</a><a href="languages.html">vs Other Languages</a></div>'
      +'<div class="mob-section"><div class="mob-section-title">Build</div>'
      +'<a href="editor.html">Editor</a><a href="playground.html">Playground</a><a href="api.html">Compiler API</a></div>'
      +'<div class="mob-section"><div class="mob-section-title">Docs</div>'
      +'<a href="u_language.html">Language Spec</a><a href="Formats.html">Formats</a><a href="u-keyword.html">u keyword</a><a href="Dataframe.html">Dataframe</a><a href="AI.html">AI</a><a href="Library.html">Library</a><a href="FEATURE_MATRIX.html">Feature Status</a></div>'
      +'<div class="mob-section"><div class="mob-section-title">Platform</div>'
      +'<a href="server.html">Server</a><a href="transpile.html">About Transpilation</a><a href="web.html">Web & Templates</a></div>'
      +'<div class="mob-section"><div class="mob-section-title">Safebox</div>'
      +'<a href="ULanguage.html">Why U</a><a href="analysis.html">Analysis Engine</a><a href="comparison.html">Comparison</a><a href="possibilities.html">Possibilities</a></div>';
    document.body.appendChild(panel);
    
    var backdrop=document.createElement('div');
    backdrop.className='mob-backdrop';backdrop.id='mobBackdrop';
    document.body.appendChild(backdrop);
  }

  // Wire up hamburger button:
  var btn=document.getElementById('mobMenuBtn');
  var panel=document.getElementById('mobPanel');
  var close=document.getElementById('mobClose');
  var backdrop=document.getElementById('mobBackdrop');
  function open(){if(panel)panel.classList.add('open');if(backdrop)backdrop.classList.add('open')}
  function shut(){if(panel)panel.classList.remove('open');if(backdrop)backdrop.classList.remove('open')}
  if(btn)btn.addEventListener('click',open);
  if(close)close.addEventListener('click',shut);
  if(backdrop)backdrop.addEventListener('click',shut);
  if(panel)panel.querySelectorAll('a').forEach(function(a){a.addEventListener('click',shut)});
})();
