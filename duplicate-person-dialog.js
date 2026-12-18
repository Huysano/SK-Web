// Aviso compartido por los formularios de SK Web y Plaza Blending.
(()=>{
  'use strict';
  function selectNumber(node){
    const selection=window.getSelection(),range=document.createRange();
    range.selectNodeContents(node);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  async function copyNumber(node){
    try{
      await navigator.clipboard.writeText(node.textContent);
      return true;
    }catch{
      // Algunos navegadores integrados solo permiten copiar una selección.
      selectNumber(node);
      try{if(document.execCommand('copy'))return true}catch{}
      return false;
    }
  }

  window.SKDuplicatePersonDialog=person=>{
    // El buscador usa la grafía original, incluidos los ceros iniciales y separadores.
    const number=String(person.documento||person.document||'').trim();
    const name=person.nombre||[person.primerNombre,person.segundoNombre,person.primerApellido,person.segundoApellido].filter(Boolean).join(' ');
    const title='Este funcionario ya se encuentra registrado';
    const message='Vuelve a buscarlo usando el número de documento.';
    const dialog=document.createElement('dialog');
    if(!dialog.showModal)return alert([title,message,number].join('\n\n'));
    dialog.id='duplicatePersonDialog';
    dialog.setAttribute('aria-labelledby','duplicatePersonTitle');
    dialog.setAttribute('aria-describedby','duplicatePersonMessage duplicatePersonNumber');
    dialog.innerHTML=`
      <style>
        #duplicatePersonDialog{width:min(500px,calc(100vw - 28px));max-height:90vh;max-height:90dvh;overflow:auto;box-sizing:border-box;border:1px solid #dbe4ea;border-radius:18px;padding:clamp(16px,5vw,28px);background:white;color:#173d59;text-align:center;box-shadow:0 24px 70px #102d4152;font:1rem/1.4 system-ui,-apple-system,Segoe UI,sans-serif}
        #duplicatePersonDialog::backdrop{background:#102d4199}
        #duplicatePersonDialog .noticeIcon{display:grid;place-items:center;margin:0 auto 14px;width:52px;height:52px;border-radius:50%;background:#fff1ce;color:#8b5600;font-size:1.9rem;font-weight:800}
        #duplicatePersonDialog h2{margin:0 auto 10px;font-size:1.4rem;line-height:1.22;color:inherit;text-wrap:balance}
        #duplicatePersonDialog p{margin:0;font-size:1rem;color:inherit;text-wrap:balance}
        #duplicatePersonDialog .documentCard{margin:18px 0 12px;padding:14px 10px;background:#f2f6f9;border-radius:12px;border:1px solid #dce5ec;overflow-wrap:anywhere}
        #duplicatePersonDialog small{display:block;color:#486176;font-size:.95rem}
        #duplicatePersonNumber{display:block;margin:5px 0 12px;color:#102f45;font-size:clamp(1.35rem,7.2vw,2.2rem);font-weight:850;line-height:1.2;font-variant-numeric:tabular-nums;-webkit-user-select:all;user-select:all}
        #duplicatePersonDialog button{box-sizing:border-box;display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:48px;margin:0;padding:12px;border:0;border-radius:10px;background:#173d59;color:white;font:700 1rem system-ui;cursor:pointer}
        #duplicatePersonDialog button:focus-visible{outline:3px solid #e5b944;outline-offset:2px}
        #duplicatePersonDialog button.copied{background:#1c7046}
        #duplicatePersonDialog button.dismiss{background:white;color:#173d59;border:1px solid #aac1d0}
        #duplicatePersonDialog [role=status]:not(:empty){margin-top:10px;font-size:.95rem}
      </style>
      <div class="noticeIcon" aria-hidden="true">!</div>
      <h2 id="duplicatePersonTitle"></h2>
      <p id="duplicatePersonMessage"></p>
      <div class="documentCard">
        <small></small>
        <strong id="duplicatePersonNumber"></strong>
        <button type="button" autofocus>
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M15 5V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h1"/></svg>
          <span>COPIAR DOCUMENTO</span>
        </button>
        <div role="status"></div>
      </div>
      <button type="button" class="dismiss">ENTENDIDO</button>`;
    const code=dialog.querySelector('strong'),copy=dialog.querySelector('button'),status=dialog.querySelector('[role=status]');
    dialog.querySelector('h2').textContent=title;
    dialog.querySelector('p').textContent=message;
    dialog.querySelector('small').textContent=[name,person.empresa].filter(Boolean).join(' · ');
    code.textContent=number;
    copy.addEventListener('click',async()=>{
      const copied=await copyNumber(code);
      copy.classList.toggle('copied',copied);
      status.textContent=copied?'Documento copiado.':'Selecciona el número y usa la opción Copiar de tu dispositivo.';
    });
    dialog.querySelector('.dismiss').addEventListener('click',()=>dialog.close());
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    document.body.append(dialog);
    dialog.showModal();
  };
})();
