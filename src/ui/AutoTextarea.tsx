import { useCallback, useLayoutEffect, useRef, type TextareaHTMLAttributes } from 'react';

/**
 * Поле, которое растёт под длину текста: длинное объяснение видно целиком,
 * без прокрутки внутри поля. Высота не меньше, чем задано через rows / CSS.
 */
export function AutoTextarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null);

  const fit = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    // scrollHeight не включает рамку — добавляем её, иначе появится полоса прокрутки.
    const border = el.offsetHeight - el.clientHeight;
    el.style.height = `${el.scrollHeight + border}px`;
  }, []);

  useLayoutEffect(fit, [props.value, fit]);

  useLayoutEffect(() => {
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [fit]);

  return <textarea {...props} ref={ref} className={`auto-grow ${props.className ?? ''}`.trim()} />;
}
