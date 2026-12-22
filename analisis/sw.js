self.addEventListener('fetch',event=>{
 const request=event.request;
 if(request.method==='GET'&&new URL(request.url).origin===self.location.origin){
  event.respondWith(fetch(request));
 }
});
