// Cruuz storefront: small progressive enhancements only. Site works without JS.
(function(){
  var btn=document.querySelector('.menu-btn'), nav=document.getElementById('site-nav');
  if(btn&&nav){
    btn.addEventListener('click',function(){
      var open=nav.classList.toggle('open');
      btn.setAttribute('aria-expanded',open?'true':'false');
    });
    document.addEventListener('keydown',function(e){
      if(e.key==='Escape'&&nav.classList.contains('open')){nav.classList.remove('open');btn.setAttribute('aria-expanded','false');btn.focus();}
    });
  }
  // Product gallery
  var main=document.getElementById('gallery-main');
  if(main){
    document.querySelectorAll('.thumbs button').forEach(function(b){
      b.addEventListener('click',function(){
        main.src=b.dataset.src; main.alt=b.dataset.alt;
        document.querySelectorAll('.thumbs button').forEach(function(x){x.removeAttribute('aria-current')});
        b.setAttribute('aria-current','true');
      });
    });
  }
  // Shop filters
  var filters=document.querySelectorAll('.filters button');
  if(filters.length){
    var status=document.getElementById('filter-status');
    filters.forEach(function(f){
      f.addEventListener('click',function(){
        var cat=f.dataset.cat, n=0;
        filters.forEach(function(x){x.setAttribute('aria-pressed',x===f?'true':'false')});
        document.querySelectorAll('[data-category]').forEach(function(c){
          var show=cat==='all'||c.dataset.category===cat; c.hidden=!show; if(show)n++;
        });
        if(status)status.textContent=n+' products shown';
      });
    });
  }
})();
