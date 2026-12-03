/* Landing page behaviour: pricing toggle, the story player for the live demos, pinned lists and the phone menu. */
(function(){
  var m=document.getElementById('bill-m'),y=document.getElementById('bill-y');
  function set(k){m.setAttribute('aria-pressed',k==='m');y.setAttribute('aria-pressed',k==='y');
    document.querySelectorAll('[data-m]').forEach(function(e){e.textContent=e.getAttribute('data-'+k)});}
  m.addEventListener('click',function(){set('m')});y.addEventListener('click',function(){set('y')});
  })();
(function(){
var RM=matchMedia('(prefers-reduced-motion: reduce)').matches;
var RM=matchMedia('(prefers-reduced-motion: reduce)').matches;
/* ---- story player: plays HTML scenes beat by beat while visible ---- */
function story(root,cfg){
  var beats=[].slice.call(root.querySelectorAll('[data-beat],[data-temp]')),texts=[].slice.call(root.querySelectorAll('[data-text]'));
  var timers=[],run=0,visible=false,allowed=cfg.allowed!==false,playing=false,t0=0;
  function clear(){timers.forEach(clearTimeout);timers=[]}
  var api={
    on:function(n){beats.forEach(function(e){if(e.dataset.beat===n||e.dataset.temp===n)e.classList.add('is-in')})},
    off:function(n){beats.forEach(function(e){if(e.dataset.temp===n)e.classList.remove('is-in')})},
    at:function(ms,fn){timers.push(setTimeout(fn,Math.max(0,t0+ms-performance.now())))},
    type:function(el,start,speed){var t=el.dataset.text;for(var i=1;i<=t.length;i++)(function(i){api.at(start+i*speed,function(){el.textContent=t.slice(0,i)})})(i);return start+t.length*speed},
    count:function(name,start,dur){root.querySelectorAll('[data-count-beat="'+name+'"]').forEach(function(el){countUp(el,dur||900,start)})}
  };
  function reset(){clear();t0=performance.now();root.classList.remove('is-ending');beats.forEach(function(e){e.classList.remove('is-in')});texts.forEach(function(e){e.textContent=''})}
  function loop(){var me=++run;reset();root.dataset.playing='';var end=cfg.play(api);
    if(cfg.loop!==false){api.at(end,function(){root.classList.add('is-ending')});api.at(end+600,function(){if(me===run&&playing)loop()})}}
  function finish(){run++;clear();delete root.dataset.playing;root.classList.remove('is-ending');texts.forEach(function(e){e.textContent=e.dataset.text});
    root.querySelectorAll('[data-count]').forEach(function(e){e.textContent=fmt(+e.dataset.count)})}
  function update(){var go=visible&&allowed&&!document.hidden;if(go===playing)return;playing=go;go?loop():finish()}
  if(RM)return{setAllowed:function(){}};
  new IntersectionObserver(function(es){visible=es[es.length-1].isIntersecting;update()},{threshold:.3}).observe(root);
  document.addEventListener('visibilitychange',update);
  return{setAllowed:function(v){allowed=v;update()}};
}
function fmt(n){return n.toLocaleString('en-US')}
function countUp(el,dur,delay){var to=+el.dataset.count;el.textContent='0';setTimeout(function(){var s=performance.now();(function f(now){var p=Math.min(1,(now-s)/dur),e=1-Math.pow(1-p,3);el.textContent=fmt(Math.round(to*e));if(p<1)requestAnimationFrame(f)})(s)},delay||0)}

/* hero scene: Emma writes, AI types, visit gets booked */
var hero=document.querySelector('[data-story="hero"]');
if(hero)story(hero,{play:function(a){
  a.at(200,function(){a.on('newlead')});
  a.at(300,function(){a.on('ev')});a.at(700,function(){a.on('convo')});a.at(900,function(){a.on('m1')});
  a.at(1700,function(){a.on('typing')});a.at(2900,function(){a.off('typing');a.on('m2')});
  var done=a.type(hero.querySelector('[data-beat="m2"] [data-text]'),2900,22);
  a.at(done+900,function(){a.on('m3')});
  a.at(done+1900,function(){a.on('booked');a.off('newlead');a.on('hdrbooked')});
  a.at(done+2500,function(){a.on('newtask')});
  return done+6500;}});

/* scenes for the "how it works" canvases */
var scenes={
  inbox:function(a){a.at(200,function(){a.on('r1')});a.at(500,function(){a.on('r2')});a.at(800,function(){a.on('r3')});
    a.at(1600,function(){a.on('p1')});a.at(2200,function(){a.on('p2')});a.at(2800,function(){a.on('p3')});return 7000},
  calendar:function(a){['b1','b2','b3','b4','b5'].forEach(function(b,i){a.at(200+i*160,function(){a.on(b)})});a.at(1700,function(){a.on('bnew')});return 7000},
  reminders:function(a){a.at(200,function(){a.on('q1')});a.at(700,function(){a.on('q2')});a.at(1500,function(){a.on('q1p')});a.at(2300,function(){a.on('q2p')});return 7000},
  analytics:function(a){a.at(200,function(){a.on('k1');a.count('k1',0,1100)});a.at(400,function(){a.on('k2');a.count('k2',0,900)});a.at(600,function(){a.on('k3')});a.at(700,function(){a.on('line')});return 8000},
  flow:function(a){
    var el=document.querySelector('[data-story="flow"] [data-text]'),t=300;
    function step(n,dur,edge,fn){var s=t;a.at(s,function(){a.on('r'+n)});a.at(s+dur,function(){a.off('r'+n);a.on('d'+n);if(edge)a.on(edge)});if(fn)fn(s);t=s+dur+650}
    step(1,700,'e1');
    a.at(t,function(){a.on('r2')});var done=a.type(el,t+350,24);a.at(done+300,function(){a.off('r2');a.on('d2');a.on('e2')});t=done+950;
    step(3,1000,'e3');
    step(4,800,'e4');
    step(5,1000,'e6');
    step(7,900,null);
    return t+3800}
};
document.querySelectorAll('.feat [data-story]').forEach(function(el){if(scenes[el.dataset.story])story(el,{play:scenes[el.dataset.story]})});

/* pinned list: highlight the section in view, slide the bar */
var links=[].slice.call(document.querySelectorAll('.pin a')),feats=links.map(function(l){return document.querySelector(l.getAttribute('href'))}),bar=document.querySelector('.pin .bar'),cur=-1,narrow=matchMedia('(max-width: 1000px)');
function place(){var l=links[cur];if(!l||!bar)return;
  if(narrow.matches){bar.style.left=l.offsetLeft+'px';bar.style.width=l.offsetWidth+'px'}
  else{bar.style.left='';bar.style.width='';bar.style.top=l.offsetTop+'px';bar.style.height=l.offsetHeight+'px'}}
function setCur(i){if(i===cur)return;cur=i;links.forEach(function(l,k){k===i?l.setAttribute('aria-current','true'):l.removeAttribute('aria-current')});place();
  if(narrow.matches){var ol=links[i].closest('ol');ol.scrollTo({left:links[i].offsetLeft-24,behavior:RM?'auto':'smooth'})}}
function pick(){var line=innerHeight*.4,best=0;feats.forEach(function(f,k){if(f&&f.getBoundingClientRect().top<line)best=k});setCur(best)}
if(links.length){addEventListener('scroll',pick,{passive:true});addEventListener('resize',function(){place();pick()});pick()}

var top=document.getElementById('top'),heroSec=document.querySelector('.hero');function hs(){top.classList.toggle('solid',scrollY>heroSec.offsetHeight-80)}addEventListener('scroll',hs,{passive:true});hs();

/* top tabs follow the page like section tabs in the CRM */
var tabs=[].slice.call(document.querySelectorAll('.nav a[href^="#"]')),tsec=tabs.map(function(a){return document.querySelector(a.getAttribute('href'))});
function tpick(){var k=-1;tsec.forEach(function(s,i){if(s&&s.getBoundingClientRect().top<innerHeight*.45)k=i});tabs.forEach(function(a,i){i===k?a.setAttribute('aria-current','true'):a.removeAttribute('aria-current')})}
addEventListener('scroll',tpick,{passive:true});tpick();

/* the workflow stage is drawn at 1000px wide and scaled to fit, like a picture */
var stage=document.querySelector('.stage'),flow=document.querySelector('.flow');
if(stage&&window.ResizeObserver){new ResizeObserver(function(){var wide=innerWidth>760,w=flow.clientWidth,s=wide?Math.min(1,w/860):1;
  stage.style.setProperty('--s',s);flow.style.height=wide?(480*s)+'px':''}).observe(flow)}
})();

/* phone menu and the language picker (the CRM opens in the language chosen here) */
(function(){
  var top=document.getElementById('top'),btn=document.getElementById('menuBtn');
  if(btn){btn.addEventListener('click',function(){var o=top.classList.toggle('open');btn.setAttribute('aria-expanded',o)});
    document.querySelectorAll('#mainNav a').forEach(function(a){a.addEventListener('click',function(){top.classList.remove('open');btn.setAttribute('aria-expanded','false')})})}
  var KEY='voronix-language',sel=[].slice.call(document.querySelectorAll('[data-lang]')),cur='en';
  try{cur=localStorage.getItem(KEY)||cur}catch(e){}
  sel.forEach(function(s){s.value=cur;s.addEventListener('change',function(){try{localStorage.setItem(KEY,s.value)}catch(e){}sel.forEach(function(o){o.value=s.value})})});
})();
