import { useRef } from 'react';
export { ReviewDialog as SupportCaseDialog } from '../components/ReviewDialog';

export function useCaseCommandKey() {
  const last = useRef({ input: '', key: '' });
  return (body: unknown) => {
    const input = JSON.stringify(body);
    if (last.current.input !== input) last.current = { input, key: crypto.randomUUID() };
    return last.current.key;
  };
}
