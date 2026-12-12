/* "Env" estático do Painel de TCCs.
 * O site é HTML servido cru (sem build e sem servidor), então não há como ler um .env:
 * este arquivo faz esse papel e vai versionado. A credencial fica visível para quem abrir
 * o código-fonte; serve de porta de entrada, não de proteção de dado sensível. */
window.PAINEL_TCCS_ENV = Object.freeze({
  usuario: 'admin',
  senha: 'tcc@senac'
});
