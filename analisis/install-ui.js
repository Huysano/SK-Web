(()=>{
 'use strict';
 const installButton=document.querySelector('#instalarApp');
 const updateButton=document.querySelector('#actualizarApp');
 let installPrompt=null,updating=false;
 const standalone=()=>window.matchMedia('(display-mode: standalone)').matches||window.navigator.standalone===true;
 const installHelp=()=>{
  if(/iphone|ipad|ipod/i.test(navigator.userAgent)){
   alert('Para instalar Análisis en iPhone o iPad, toca Compartir y luego Agregar a pantalla de inicio.');
   return;
  }
  alert('Abre el menú del navegador y elige Instalar aplicación o Agregar a pantalla principal.');
 };
 function updateInstallButton(){
  installButton.hidden=standalone();
  installButton.textContent='INSTALAR APP';
 }
 window.addEventListener('beforeinstallprompt',event=>{
  event.preventDefault();installPrompt=event;updateInstallButton();
 });
 window.addEventListener('appinstalled',()=>{installPrompt=null;updateInstallButton();});
 window.matchMedia('(display-mode: standalone)').addEventListener?.('change',updateInstallButton);
 installButton.addEventListener('click',async()=>{
  if(!installPrompt){installHelp();return;}
  const prompt=installPrompt;installPrompt=null;installButton.disabled=true;
  try{await prompt.prompt();await prompt.userChoice;}
  catch(error){console.warn('No se pudo mostrar la instalación de Análisis:',error);installHelp();}
  finally{installButton.disabled=false;updateInstallButton();}
 });
 updateButton.addEventListener('click',async()=>{
  if(updating)return;
  updating=true;updateButton.disabled=true;updateButton.setAttribute('aria-busy','true');
  updateButton.title='Actualizando app';
  try{
   if(navigator.onLine===false)throw new Error('Conéctate a internet para actualizar Análisis.');
   const stamp=Date.now(),url=new URL('./index.html',location.href);
   url.searchParams.set('appUpdate',String(stamp));
   const response=await fetch(url.href,{cache:'no-store',credentials:'omit'});
   if(!response.ok)throw new Error('No se pudo obtener la versión más reciente de Análisis.');
   const html=await response.text();
   if(!html.includes('id="actualizarApp"'))throw new Error('El repositorio devolvió una versión incompleta de Análisis.');
   window.analisis.prepararActualizacion();
   location.replace(url.href);
  }catch(error){
   window.analisis.cancelarActualizacion();
   updating=false;updateButton.disabled=false;updateButton.removeAttribute('aria-busy');
   updateButton.title='Actualizar app';
   console.error(error);
   alert(error?.message||'No se pudo actualizar la aplicación.');
  }
 });
 window.addEventListener('pageshow',()=>{if(updating)window.analisis.cancelarActualizacion();});
 if('serviceWorker'in navigator){
  navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'})
   .catch(error=>console.warn('No se pudo preparar la instalación de Análisis:',error));
 }
 updateInstallButton();
})();
