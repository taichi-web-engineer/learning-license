import { ShieldAlert, Zap } from 'lucide-react';

export function CheatSheetView() {
  return (
    <div className="space-y-5 pb-24 lg:pb-10">
      <header>
        <h1 className="flex items-center gap-2 text-lg font-bold text-white lg:text-2xl">
          <Zap className="h-5 w-5 text-amber-400" />
          ポケット暗記チートシート
        </h1>
        <p className="mt-1 text-xs text-slate-400">
          オフラインでも開ける最重要テーブル。スキマ時間の見直し専用。
        </p>
      </header>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Ring sleeve */}
        <section className="rounded-2xl bg-slate-900 p-4 ring-1 ring-slate-800 lg:p-5">
          <h2 className="text-sm font-bold text-amber-300">
            1. リングスリーブ圧着（1.6mm=1点 / 2.0mm=2点）
          </h2>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-xs lg:text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-1.5">電線の組み合わせ</th>
                  <th className="py-1.5">スリーブ</th>
                  <th className="py-1.5">刻印</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70 text-slate-200">
                <tr className="bg-amber-500/10 font-bold text-amber-200">
                  <td className="py-2">1.6×2本（2点・特別！）</td>
                  <td>小</td>
                  <td>○（極小）</td>
                </tr>
                <tr>
                  <td className="py-2">1.6×3本 / 1.6×4本</td>
                  <td>小</td>
                  <td>小</td>
                </tr>
                <tr>
                  <td className="py-2">2.0×1 ＋ 1.6×1〜2本</td>
                  <td>小</td>
                  <td>小</td>
                </tr>
                <tr className="bg-rose-500/10 text-rose-200">
                  <td className="py-2">2.0×2本（要注意！）</td>
                  <td>中</td>
                  <td>中</td>
                </tr>
                <tr>
                  <td className="py-2">2.0×1 ＋ 1.6×3本 / 1.6×5〜6本</td>
                  <td>中</td>
                  <td>中</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* Insulation & Grounding */}
        <section className="rounded-2xl bg-slate-900 p-4 ring-1 ring-slate-800 lg:p-5">
          <h2 className="text-sm font-bold text-emerald-300">
            2. 絶縁抵抗（以上）vs 接地抵抗（以下）
          </h2>
          <div className="mt-2.5 grid grid-cols-1 gap-2.5 text-xs lg:text-sm">
            <div className="rounded-xl bg-slate-950/80 p-3">
              <div className="font-bold text-slate-200">絶縁抵抗（壁は厚いほど良い＝以上）</div>
              <ul className="mt-1.5 space-y-1 text-slate-300">
                <li>
                  • 100V / 単相3線（対地150V以下）：
                  <strong className="text-emerald-300">0.1 MΩ 以上</strong>
                </li>
                <li>
                  • 三相200V（300V以下・対地150V超）：
                  <strong className="text-emerald-300">0.2 MΩ 以上</strong>
                </li>
                <li>
                  • 300V超（400V等）：
                  <strong className="text-emerald-300">0.4 MΩ 以上</strong>
                </li>
              </ul>
            </div>
            <div className="rounded-xl bg-slate-950/80 p-3">
              <div className="font-bold text-slate-200">接地抵抗（非常口は狭い抵抗ほど良い＝以下）</div>
              <ul className="mt-1.5 space-y-1 text-slate-300">
                <li>
                  • D種（300V以下）：<strong className="text-sky-300">100 Ω 以下</strong>
                  （0.5秒漏電遮断器あり→500Ω以下）
                </li>
                <li>
                  • C種（300V超）：<strong className="text-sky-300">10 Ω 以下</strong>
                  （0.5秒漏電遮断器あり→500Ω以下）
                </li>
                <li>
                  • 接地線の最小太さ：軟銅線 <strong className="text-sky-300">1.6 mm 以上</strong>
                </li>
              </ul>
            </div>
          </div>
        </section>

        {/* Allowable current & reduction factor */}
        <section className="rounded-2xl bg-slate-900 p-4 ring-1 ring-slate-800 lg:p-5">
          <h2 className="text-sm font-bold text-sky-300">
            3. 許容電流（IV単線）＆ 減少係数（7の段）
          </h2>
          <div className="mt-2.5 grid grid-cols-4 gap-1.5 text-center text-xs lg:text-sm">
            {[
              ['1.6mm', '27A'],
              ['2.0mm', '35A'],
              ['2.6mm', '48A'],
              ['3.2mm', '62A'],
            ].map(([mm, amp]) => (
              <div key={mm} className="rounded-xl bg-slate-950/80 p-2.5">
                <div className="text-slate-400">{mm}</div>
                <div className="mt-0.5 font-bold text-sky-300">{amp}</div>
              </div>
            ))}
          </div>
          <div className="mt-2.5 grid grid-cols-3 gap-1.5 text-center text-xs lg:text-sm">
            {[
              ['3本以下', '× 0.70'],
              ['4本', '× 0.63'],
              ['5〜6本', '× 0.56'],
            ].map(([cnt, coef]) => (
              <div key={cnt} className="rounded-xl bg-slate-950/80 p-2.5">
                <div className="text-slate-400">{cnt}</div>
                <div className="mt-0.5 font-bold text-amber-300">{coef}</div>
              </div>
            ))}
          </div>
        </section>

        {/* Branch circuit */}
        <section className="rounded-2xl bg-slate-900 p-4 ring-1 ring-slate-800 lg:p-5">
          <h2 className="text-sm font-bold text-purple-300">
            4. 分岐回路（ブレーカ・最小電線・コンセント）
          </h2>
          <ul className="mt-2.5 space-y-2 text-xs text-slate-300 lg:text-sm">
            <li>• 15A配線用遮断器 → 1.6mm以上 / 15A以下</li>
            <li>
              • 20A配線用遮断器 → <strong className="text-amber-300">1.6mm以上</strong> /
              20A以下（15Aも可）
            </li>
            <li>
              • 20Aヒューズ → <strong className="text-rose-300">2.0mm以上</strong> / 20A以下
            </li>
            <li>• 30A配線用遮断器 → 2.6mm以上 / 20A〜30A（15A不可）</li>
          </ul>
        </section>

        {/* Ginou major defect reminders */}
        <section className="rounded-2xl bg-rose-950/25 p-4 ring-1 ring-rose-500/30 lg:col-span-2 lg:p-5">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-rose-300">
            <ShieldAlert className="h-4 w-4" />
            5. 技能試験 一発アウト（重大欠陥）TOP5
          </h2>
          <ul className="mt-2.5 grid grid-cols-1 gap-2 text-xs text-rose-100/90 lg:grid-cols-2 lg:text-sm">
            <li>1. 極性逆（白線＝コンセントW側・ランプ外側の銀ねじ）</li>
            <li>2. リングスリーブ刻印ミス（1.6×2は○、2.0×2は中）</li>
            <li>3. 差込コネクタ・埋込器具の心線露出（少しでもNG）</li>
            <li>4. のの字曲げが反時計回り・被覆噛み込み</li>
            <li>5. ランプレセプタクルの台座外で外装剥ぎ終わり</li>
          </ul>
        </section>
      </div>
    </div>
  );
}
