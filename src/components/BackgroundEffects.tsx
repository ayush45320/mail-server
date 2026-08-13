import { useEffect, useRef } from 'react';

interface Particle {
  x: number;
  y: number;
  r: number;
  op: number;
  phase: number;
  pulseSpeed: number;
  speedX: number;
  speedY: number;
  col: string;
  depth: number;
}

export function BackgroundEffects() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let W = 0;
    let H = 0;
    let RAF = 0;

    const particles: Particle[] = [];
    const maxParticles = prefersReduced ? 34 : 70;

    function resize() {
      if (!canvas) return;
      W = canvas.width = window.innerWidth;
      H = canvas.height = window.innerHeight;
    }

    function initParticles() {
      particles.length = 0;
      for (let i = 0; i < maxParticles; i++) {
        const depth = 0.3 + Math.random() * 0.7;
        particles.push({
          x: Math.random() * W,
          y: Math.random() * H,
          r: (0.6 + Math.random() * 1.8) * depth,
          op: (0.2 + Math.random() * 0.55) * depth,
          phase: Math.random() * Math.PI * 2,
          pulseSpeed: 0.003 + Math.random() * 0.006,
          speedX: (Math.random() - 0.5) * 0.18 * depth,
          speedY: (Math.random() - 0.5) * 0.18 * depth,
          col:
            Math.random() < 0.55
              ? Math.random() < 0.6
                ? '167, 139, 250'
                : '139, 92, 246'
              : '255, 255, 255',
          depth,
        });
      }
    }

    function draw() {
      if (!ctx) return;

      ctx.clearRect(0, 0, W, H);

      for (const p of particles) {
        p.x += p.speedX;
        p.y += p.speedY;

        if (p.x < -20) p.x = W + 20;
        if (p.x > W + 20) p.x = -20;
        if (p.y < -20) p.y = H + 20;
        if (p.y > H + 20) p.y = -20;

        p.phase += p.pulseSpeed;
        const tw = p.op * (0.55 + 0.45 * Math.sin(p.phase));

        const glowR = Math.max(0.1, p.r * 4.5);
        const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, glowR);
        grad.addColorStop(0, `rgba(${p.col}, ${(tw * 0.9).toFixed(3)})`);
        grad.addColorStop(0.4, `rgba(${p.col}, ${(tw * 0.25).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${p.col}, 0)`);
        ctx.beginPath();
        ctx.arc(p.x, p.y, glowR, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();
      }

      RAF = requestAnimationFrame(draw);
    }

    resize();
    initParticles();
    if (!prefersReduced) draw();

    let rt: ReturnType<typeof setTimeout>;
    const onResize = () => {
      clearTimeout(rt);
      rt = setTimeout(() => {
        resize();
        initParticles();
      }, 150);
    };

    const onVisibility = () => {
      if (document.hidden) cancelAnimationFrame(RAF);
      else if (!prefersReduced) draw();
    };

    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelAnimationFrame(RAF);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return (
    <>
      <div className="glow-blob-container" aria-hidden="true">
        <div className="glow-blob blob-purple" />
        <div className="glow-blob blob-pink" />
        <div className="glow-blob blob-cyan" />
        <div className="glow-blob blob-indigo" />
      </div>
      <canvas ref={canvasRef} id="starfield" aria-hidden="true" />
    </>
  );
}
