// As contas do useWindow, sem React, para dar para testar.

/** Linhas a mais montadas de cada lado, para a rolagem não mostrar buraco. */
const EXTRA = 2;

/** As linhas em volta da linha `at`, cobrindo a tela com ela em cima ou embaixo. */
export const rowsAround = (at: number, fits: number) => ({ from: Math.max(0, at - fits - EXTRA), to: at + fits + EXTRA + 1 });

/** As linhas que aparecem com a rolagem em `top`. */
export const rowsInView = (top: number, step: number, fits: number) => {
  const first = Math.floor(top / step);
  return { from: Math.max(0, first - EXTRA), to: first + fits + EXTRA + 1 };
};
