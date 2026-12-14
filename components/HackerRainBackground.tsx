import React, { useEffect, useRef } from 'react';

interface HackerRainBackgroundProps {
  /** 'win' 为黑客霓虹绿，'lose' 为防火墙拦截警报红 */
  variant: 'win' | 'lose';
}

// 纯黑客/终端科技感字符集（无任何日文片假名）
const HACKER_GLYPHS = '0101010101ABCDEF0123456789>_#$%{}[]/\\|:;=+*^~';

interface RainColumn {
  x: number;
  y: number;
  speed: number;
  fontSize: number;
  depth: number; // 0=远景, 1=中景, 2=近景
  trailLength: number;
  chars: string[];
  mutateTick: number;
}

const HackerRainBackground: React.FC<HackerRainBackgroundProps> = ({ variant }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) return;

    const prefersReduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const isWin = variant === 'win';

    const palette = isWin
      ? {
          head: '#d1fae5',
          headHalo: 'rgba(0, 255, 65, 0.24)',
          bright: '#00ff41',
          mid: '#16a34a',
          dim: '#052e16',
          solidBg: '#040906',
        }
      : {
          head: '#ffe4e6',
          headHalo: 'rgba(255, 46, 76, 0.24)',
          bright: '#ff2e4c',
          mid: '#be123c',
          dim: '#3b0812',
          solidBg: '#0a0406',
        };

    const pickGlyph = () => HACKER_GLYPHS[Math.floor(Math.random() * HACKER_GLYPHS.length)];

    let width = window.innerWidth;
    let height = window.innerHeight;
    let columns: RainColumn[] = [];
    let rafId = 0;

    const buildColumns = () => {
      // 控制 DPR<=1.5 降低高分屏像素填充开销，彻底杜绝掉帧
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const colCount = Math.max(24, Math.min(44, Math.floor(width / 34)));
      const stepX = width / colCount;

      columns = Array.from({ length: colCount }, (_, i) => {
        const depthRoll = Math.random();
        const depth = depthRoll < 0.35 ? 0 : depthRoll < 0.78 ? 1 : 2;
        const fontSize = depth === 0 ? 12 : depth === 1 ? 16 : 21;
        // 30fps 下等价于丝滑缓降速度
        const speed = depth === 0 ? 1.0 + Math.random() * 0.7 : depth === 1 ? 1.7 + Math.random() * 1.0 : 2.5 + Math.random() * 1.3;
        const trailLength = depth === 0 ? 10 + Math.floor(Math.random() * 6) : 12 + Math.floor(Math.random() * 8);

        return {
          x: i * stepX + (Math.random() - 0.5) * stepX * 0.35,
          y: Math.random() * (height + 260) - 200,
          speed,
          fontSize,
          depth,
          trailLength,
          chars: Array.from({ length: trailLength }, pickGlyph),
          mutateTick: Math.floor(Math.random() * 8),
        };
      });
    };

    buildColumns();
    window.addEventListener('resize', buildColumns);

    let frame = 0;
    let lastDrawTime = 0;
    const FRAME_INTERVAL_MS = 33; // ~30fps：流畅省电，不抢前景文字淡入的合成线程

    const renderOnce = () => {
      frame += 1;
      ctx.globalAlpha = 1;
      ctx.fillStyle = palette.solidBg;
      ctx.fillRect(0, 0, width, height);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';

      for (const col of columns) {
        const lineHeight = col.fontSize * 1.3;
        ctx.font = `${col.depth === 2 ? '600' : '400'} ${col.fontSize}px Consolas, monospace`;

        if (!prefersReduced && (frame + col.mutateTick) % 6 === 0) {
          const idx = Math.floor(Math.random() * col.chars.length);
          col.chars[idx] = pickGlyph();
        }

        for (let j = 0; j < col.trailLength; j++) {
          const charY = col.y - j * lineHeight;
          if (charY < -lineHeight || charY > height + lineHeight) continue;

          const progress = j / col.trailLength;
          const depthAlpha = col.depth === 0 ? 0.35 : col.depth === 1 ? 0.62 : 0.88;
          const fadeAlpha = Math.max(0, (1 - progress) * depthAlpha);

          if (j === 0) {
            // 用轻量柔光圆代替高开销 shadowBlur，保留荧光感但零卡顿
            if (col.depth >= 1) {
              ctx.globalAlpha = depthAlpha * 0.7;
              ctx.fillStyle = palette.headHalo;
              ctx.beginPath();
              ctx.arc(col.x, charY + col.fontSize * 0.5, col.fontSize * 0.65, 0, Math.PI * 2);
              ctx.fill();
            }
            ctx.fillStyle = palette.head;
            ctx.globalAlpha = Math.min(1, depthAlpha + 0.12);
          } else if (j <= 2) {
            ctx.fillStyle = palette.bright;
            ctx.globalAlpha = fadeAlpha;
          } else {
            ctx.fillStyle = progress < 0.65 ? palette.mid : palette.dim;
            ctx.globalAlpha = fadeAlpha;
          }

          ctx.fillText(col.chars[j], col.x, charY);
        }

        if (!prefersReduced) {
          col.y += col.speed;
          if (col.y - col.trailLength * lineHeight > height + 40) {
            col.y = -Math.random() * 160;
            col.chars = Array.from({ length: col.trailLength }, pickGlyph);
          }
        }
      }

      ctx.globalAlpha = 1;
    };

    const tick = (now: number) => {
      if (now - lastDrawTime >= FRAME_INTERVAL_MS) {
        lastDrawTime = now;
        renderOnce();
      }
      rafId = window.requestAnimationFrame(tick);
    };

    renderOnce();
    if (!prefersReduced) {
      rafId = window.requestAnimationFrame(tick);
    }

    return () => {
      window.removeEventListener('resize', buildColumns);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [variant]);

  return (
    <div
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
      style={{ contain: 'strict' }}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className="block w-full h-full" />
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(5, 8, 7, 0.76) 0%, rgba(5, 8, 7, 0.45) 58%, rgba(4, 6, 5, 0.25) 100%)',
        }}
      />
    </div>
  );
};

export default HackerRainBackground;
