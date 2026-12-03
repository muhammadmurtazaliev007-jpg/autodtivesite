async function api(url, method="GET", body=null){
  const opts={method,headers:{}};
  if(body){opts.headers["Content-Type"]="application/json";opts.body=JSON.stringify(body);}
  const r=await fetch(url,opts);
  try{return await r.json();}catch{return {error:"Ошибка сервера"}}
}
function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#039;"}[c]));}
async function initNav(){
  const el=document.getElementById("authNav");if(!el)return;
  const r=await api("/api/me");
  el.innerHTML=r.user?`<a href="/profile.html">${esc(r.user.name)}</a>`:`<a href="/login.html">Войти</a>`;
}
async function loadListings(params={}, target="latest"){
  const q=new URLSearchParams();
  for(const [k,v] of Object.entries(params)) if(v)q.set(k,v);
  const r=await api("/api/listings"+(q.toString()?"?"+q:""));
  renderCards(r.listings||[],target);
}
function renderCards(listings,target){
  const el=document.getElementById(target);
  if(!listings.length){el.innerHTML="<div class='form-card'><strong>Объявлений пока нет.</strong><p class='muted'>Попробуйте изменить параметры поиска.</p></div>";return;}
  el.innerHTML=listings.map(x=>`
  <article class="card">
    <a href="/car.html?id=${x.id}">${x.image?`<img src="/uploads/${x.image}" alt="">`:`<div class="no-image">Нет фото</div>`}</a>
    <div class="card-body">
      <h3>${esc(x.brand)} ${esc(x.model)}</h3>
      <div class="price">${Number(x.price).toLocaleString("ru-RU")} ₽</div>
      <div class="muted">${x.year} • ${Number(x.mileage).toLocaleString("ru-RU")} км</div>
      <div class="muted">${esc(x.city)}</div>
      <p><a class="btn" href="/car.html?id=${x.id}">Подробнее</a></p>
    </div>
  </article>`).join("");
}
async function logout(){await api("/api/logout","POST");location.href="/";}
initNav();
