// Importado antes da biblioteca de visão: dentro do worker, só vale falar com o próprio site.
// Impede o envio de telemetria mesmo em hospedagens sem cabeçalhos de segurança (GitHub Pages).
const original = self.fetch.bind(self);
self.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input, self.location.href);
  if (url.origin !== self.location.origin) return Promise.reject(new TypeError('Conexão externa bloqueada'));
  return original(input, init);
};
const open = XMLHttpRequest.prototype.open;
XMLHttpRequest.prototype.open = function (method, url, ...rest) {
  if (new URL(url, self.location.href).origin !== self.location.origin) throw new TypeError('Conexão externa bloqueada');
  return open.call(this, method, url, ...rest);
};
