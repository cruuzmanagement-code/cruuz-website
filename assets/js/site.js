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
  // Count-up numbers (respects reduced motion; final values are already in the HTML)
  var nums=document.querySelectorAll('[data-count]');
  var reduce=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if(nums.length&&!reduce&&'IntersectionObserver' in window){
    var fmt=function(n){return n.toLocaleString('en-US')};
    var run=function(el){
      // Keep the number changing at least 24 times a second: small values count linearly
      // and quickly; large ones ease out but keep some speed to the end, so they never stall.
      var target=+el.dataset.count, small=target<112, dur=small?Math.min(1400,target*1000/30):1400, t0=null;
      el.setAttribute('aria-label',fmt(target));
      var step=function(t){ if(!t0)t0=t; var p=Math.min((t-t0)/dur,1), e=small?p:0.7*(1-Math.pow(1-p,3))+0.3*p;
        el.textContent=fmt(Math.round(target*e)); if(p<1)requestAnimationFrame(step); };
      el.textContent='0'; requestAnimationFrame(step);
    };
    var io=new IntersectionObserver(function(entries){
      entries.forEach(function(en){ if(en.isIntersecting){ run(en.target); io.unobserve(en.target);} });
    },{threshold:0.4});
    nums.forEach(function(n){ io.observe(n); });
  }
})();
