import type { HelloWorldTheme } from './types';

export function helloWorldStyle(theme: HelloWorldTheme): string {
	return `.makoo-hello-world {
  position: fixed;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  display: grid;
  gap: 1.5rem;
  width: min(520px, calc(100vw - 32px));
  padding: 2rem;
  background:
    linear-gradient(180deg, rgba(255, 255, 255, 0.98), rgba(245, 247, 250, 0.96));
  border: 1px solid rgba(15, 23, 42, 0.08);
  border-radius: 24px;
  box-shadow:
    0 20px 45px rgba(15, 23, 42, 0.18),
    0 4px 12px rgba(15, 23, 42, 0.08);
  font-family:
    Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  text-align: center;
  z-index: 9999;
}

.hero {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 1rem;
}

.logo {
  display: block;
  object-fit: contain;
  filter: drop-shadow(0 10px 18px rgba(15, 23, 42, 0.14));
  transition: transform 0.25s ease;
}

.logo:hover {
  transform: translateY(-3px) scale(1.03);
}

.logo-framework {
  width: ${theme.logoSize};
  height: ${theme.logoSize};
}

.logo-makoo {
  width: 92px;
  height: 92px;
}

.hero-plus {
  color: #1f2937;
  font-size: 2.5rem;
  font-weight: 700;
  line-height: 1;
}

.content {
  display: grid;
  gap: 0.75rem;
}

.content h1 {
  margin: 0;
  color: #111827;
  font-size: clamp(2rem, 4vw, 2.75rem);
  font-weight: 700;
  line-height: 1.05;
}

.content p {
  margin: 0;
  color: #4b5563;
  font-size: 1rem;
  line-height: 1.6;
}

.content code {
  padding: 0.2rem 0.45rem;
  background: rgba(15, 23, 42, 0.06);
  border-radius: 999px;
  color: #111827;
  font-size: 0.95em;
}

.counter {
  justify-self: center;
  min-width: 180px;
  padding: 0.9rem 1.2rem;
  background: linear-gradient(135deg, ${theme.gradient});
  color: #fff;
  border: 0;
  border-radius: 999px;
  box-shadow: 0 12px 24px ${theme.shadow};
  font: inherit;
  font-size: 1rem;
  font-weight: 600;
  cursor: pointer;
  transition:
    transform 0.2s ease,
    box-shadow 0.2s ease,
    opacity 0.2s ease;
}

.counter:hover {
  transform: translateY(-2px);
  box-shadow: 0 16px 28px ${theme.hoverShadow};
}

.counter:active {
  transform: translateY(0);
}
`;
}
