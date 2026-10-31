import { useEffect, useState } from "react";

/** useState que lembra o valor no localStorage (configurações da tela de teste). */
export function useStored(key: string, initial: string) {
  const [value, setValue] = useState(() => localStorage.getItem(key) ?? initial);
  useEffect(() => localStorage.setItem(key, value), [key, value]);
  return [value, setValue] as const;
}
