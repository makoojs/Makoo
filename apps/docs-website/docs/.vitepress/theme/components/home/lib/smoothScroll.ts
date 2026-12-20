import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import 'lenis/dist/lenis.css';

let lenis: Lenis | null = null;
const tick = (time: number) => lenis?.raf(time * 1000);

// Lenis lives only while the home page is mounted; GSAP's ticker drives it so ScrollTrigger stays in sync.
export function startSmoothScroll(): void {
	if (lenis || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
	gsap.registerPlugin(ScrollTrigger);
	lenis = new Lenis({ lerp: 0.09, wheelMultiplier: 0.9 });
	lenis.on('scroll', ScrollTrigger.update);
	gsap.ticker.add(tick);
	gsap.ticker.lagSmoothing(0);
}

export function stopSmoothScroll(): void {
	if (!lenis) return;
	gsap.ticker.remove(tick);
	gsap.ticker.lagSmoothing(500, 33);
	lenis.destroy();
	lenis = null;
}

export function scrollToY(y: number): void {
	if (lenis) lenis.scrollTo(y, { duration: 1.2 });
	else window.scrollTo({ top: y });
}
