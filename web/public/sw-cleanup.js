self.addEventListener('activate', (event) => {
  event.waitUntil(caches.delete('card-media-cache-v1'));
});
