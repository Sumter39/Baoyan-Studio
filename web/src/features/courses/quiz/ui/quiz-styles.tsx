"use client";

/** 题集动效与字体：演示页与真实题集共用一份，避免两套关键帧漂移。 */
export function QuizStyles() {
  return (
    <style>{`
      @keyframes quiz-enter { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
      @keyframes quiz-pop-in { from { opacity: 0; transform: translateY(10px) scale(0.98); } to { opacity: 1; transform: none; } }
      @keyframes quiz-star-pop { 0% { transform: scale(1); } 35% { transform: scale(1.35) rotate(-8deg); } 70% { transform: scale(0.92) rotate(2deg); } 100% { transform: scale(1); } }
      @keyframes quiz-nudge-in { from { transform: translateX(-2px); } to { transform: none; } }
      @keyframes quiz-trash {
        0% { transform: rotate(0deg); }
        18% { transform: rotate(-9deg); }
        42% { transform: rotate(7deg); }
        66% { transform: rotate(-4deg); }
        84% { transform: rotate(2deg); }
        100% { transform: rotate(0deg); }
      }
      @keyframes quiz-shuffle {
        0% { transform: translate(0, 0) rotate(0deg); }
        24% { transform: translate(-2px, -0.5px) rotate(-8deg); }
        52% { transform: translate(2px, 0.5px) rotate(8deg); }
        76% { transform: translate(-0.5px, 0) rotate(-2deg); }
        100% { transform: translate(0, 0) rotate(0deg); }
      }
      @keyframes quiz-rewind { from { transform: rotate(0deg); } to { transform: rotate(-360deg); } }
      @keyframes quiz-letter-pop { 0% { transform: scale(1); } 40% { transform: scale(1.12); } 100% { transform: scale(1); } }
      @keyframes quiz-icon-pop { from { opacity: 0; transform: scale(0.4); } to { opacity: 1; transform: scale(1); } }
      @keyframes quiz-menu-in { from { opacity: 0; transform: scale(0.95); filter: blur(2px); } to { opacity: 1; transform: none; filter: blur(0); } }
      @keyframes quiz-menu-out { from { opacity: 1; transform: none; filter: blur(0); } to { opacity: 0; transform: scale(0.95); filter: blur(2px); } }
      @keyframes quiz-sheet-in { from { opacity: 0.5; transform: translateX(26px); } to { opacity: 1; transform: none; } }
      @keyframes quiz-sheet-out { from { opacity: 1; transform: none; } to { opacity: 0.5; transform: translateX(26px); } }
      @keyframes quiz-preview-in { from { opacity: 0; transform: translateX(12px); } to { opacity: 1; transform: none; } }
      @keyframes quiz-fade-in { from { opacity: 0; } to { opacity: 1; } }
      @keyframes quiz-fade-out { from { opacity: 1; } to { opacity: 0; } }
      @keyframes quiz-new-flash {
        0% { opacity: 1; }
        55% { opacity: 1; }
        100% { opacity: 0; }
      }
      @keyframes quiz-gen-row { from { grid-template-rows: 0fr; opacity: 0; transform: translateY(3px); filter: blur(3px); } to { grid-template-rows: 1fr; opacity: 1; transform: none; filter: blur(0); } }
      @keyframes quiz-dq-text-soft { from { opacity: 0; transform: translateY(-1.5px); } to { opacity: 1; transform: none; } }
      @keyframes quiz-dq-glow-soft { 0% { opacity: 0; } 45% { opacity: 0.3; } 100% { opacity: 0; } }
      @keyframes quiz-dq-text-lift { from { opacity: 0; transform: translateY(4px) scale(0.96); } to { opacity: 1; transform: none; } }
      @keyframes quiz-dq-glow-ring { 0% { opacity: 0; transform: scale(0.9); } 55% { opacity: 0.7; } 100% { opacity: 0; transform: scale(1.15); } }
      @keyframes quiz-dq-text-pop { from { opacity: 0; transform: scale(0.7); } to { opacity: 1; transform: none; } }
      @keyframes quiz-dq-glow-burst { 0% { opacity: 0; transform: scale(0.7); } 30% { opacity: 0.9; } 100% { opacity: 0; transform: scale(1.35); } }
      @keyframes quiz-detail-in { from { opacity: 0; transform: translateX(4px); } to { opacity: 1; transform: none; } }
      .quiz-chapter-motion {
        transition:
          background-color 0.22s ease-out,
          box-shadow 0.3s ease-out,
          transform 0.26s cubic-bezier(0.34, 1.4, 0.64, 1),
          translate 0.26s cubic-bezier(0.34, 1.4, 0.64, 1);
      }
      .quiz-serif {
        font-family: "Times New Roman", "Songti SC", "STSong", "Noto Serif SC", "Source Han Serif SC", "SimSun", serif;
        font-feature-settings: "lnum" 1, "tnum" 1;
      }
      @media (prefers-reduced-motion: reduce) {
        .quiz-root, .quiz-root * { animation: none !important; transition: none !important; }
      }
    `}</style>
  );
}