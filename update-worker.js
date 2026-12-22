// La instalación inicial procede normalmente. Una versión en espera solo interrumpe
// la espera cuando la única ventana del módulo ha comprobado sus datos pendientes.
self.addEventListener('message', event => {
  if (event.data?.type !== 'SK_APPLY_SYNCED_UPDATE' || !event.ports[0]) return;
  event.waitUntil((async () => {
    const reply = event.ports[0];
    try {
      const scope = self.registration.scope;
      const withinModule = client => new URL('./', client.url).href === scope;
      const clients = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
      if (!event.source || !withinModule(event.source) ||
          clients.some(client => client.id !== event.source.id && withinModule(client))) {
        reply.postMessage(false);
        return;
      }
      await self.skipWaiting();
      reply.postMessage(true);
    } catch {
      reply.postMessage(false);
    }
  })());
});
