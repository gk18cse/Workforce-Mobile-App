import { AnimatePresence, motion } from 'framer-motion';
import { Lock, Sparkles } from 'lucide-react';
import type { ReactNode } from 'react';
import { AnimatedBackground } from '../../../components/ui/AnimatedBackground';
import { ThemeToggle } from '../../../components/ui/ThemeToggle';

interface AuthLayoutProps {
  viewKey: string;
  topAction?: ReactNode;
  title: string;
  subtitle: string;
  children: ReactNode;
  footer?: ReactNode;
}

export function AuthLayout({
  viewKey,
  topAction,
  title,
  subtitle,
  children,
  footer,
}: AuthLayoutProps) {
  return (
    <div className="relative min-h-screen w-full bg-background text-foreground flex flex-col justify-between overflow-x-hidden transition-colors duration-300">
      {/* Organic Silk-Wave Motion Background */}
      <AnimatedBackground />

      {/* Top Utility Bar (Brand & Theme Toggle) */}
      <header className="relative z-20 w-full px-6 py-4 flex items-center justify-between">
        <div className="flex items-center space-x-3">
          <div className="w-8 h-8 rounded-xl bg-primary flex items-center justify-center text-white font-bold text-sm shadow-md">
            W
          </div>
          <div>
            <span className="font-sans font-bold text-sm tracking-tight text-foreground flex items-center gap-1.5">
              WorkFlow{' '}
              <span className="text-primary font-extrabold text-[10px] px-1.5 py-0.5 rounded-md bg-primary/10 border border-primary/20">
                PRO
              </span>
            </span>
            <p className="text-[10px] text-muted-foreground font-medium hidden sm:block">
              Workforce Activity &amp; Workflow Management
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-2">
          <ThemeToggle />
        </div>
      </header>

      {/* Main Authentication Container */}
      <main className="relative z-10 w-full flex-1 flex items-center justify-center px-4 sm:px-6 py-6 md:py-10">
        <div className="w-full max-w-[460px]">
          {/* Sliding Glassmorphic Card */}
          <motion.div
            initial={{ opacity: 0, x: 40, scale: 0.98 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
            className="w-full bg-card/85 dark:bg-card/75 border border-border/80 shadow-2xl rounded-2xl sm:rounded-3xl p-6 sm:p-9 backdrop-blur-xl relative overflow-hidden transition-all duration-300"
          >
            {/* Top Subtle Edge Highlight */}
            <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-border to-transparent" />

            <AnimatePresence mode="wait">
              <motion.div
                key={viewKey}
                initial={{ opacity: 0, x: 20 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -20 }}
                transition={{ duration: 0.3 }}
                className="space-y-6"
              >
                <div className="space-y-1.5 text-center sm:text-left">
                  {topAction}
                  <h1 className="font-sratome text-2xl sm:text-3xl font-extrabold tracking-wider uppercase text-foreground">
                    {title}
                  </h1>
                  <p className="text-xs text-muted-foreground font-sans">{subtitle}</p>
                </div>

                {children}

                {footer && (
                  <div className="pt-4 border-t border-border/80 text-center text-xs text-muted-foreground font-sans">
                    {footer}
                  </div>
                )}
              </motion.div>
            </AnimatePresence>
          </motion.div>

          {/* Footer Security Badges */}
          <div className="mt-6 flex items-center justify-center space-x-4 text-[10px] font-sratome uppercase tracking-widest text-muted-foreground">
            <span className="flex items-center gap-1">
              <Lock className="w-3 h-3" aria-hidden="true" /> HTTPS / TLS Protected
            </span>
            <span aria-hidden="true">•</span>
            <span className="flex items-center gap-1">
              <Sparkles className="w-3 h-3" aria-hidden="true" /> JWT + Token Rotation
            </span>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="relative z-10 w-full px-6 py-4 text-center text-[10px] font-sans text-muted-foreground">
        © 2026 WorkFlow Pro • Workforce Operational Management Platform. All rights reserved.
      </footer>
    </div>
  );
}
