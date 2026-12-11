import { useState } from 'react';
import { Leaf, Home, Store, ArrowRight, Sparkles, BarChart3, Bell, ScanLine, Recycle, BrainCircuit } from 'lucide-react';
import { Button } from '@/components/ui';

export function LandingPage({ onEnter }: { onEnter: (mode: 'login' | 'register') => void }) {
  const [demo, setDemo] = useState<'household' | 'business'>('household');

  return (
    <div className="min-h-screen bg-[#f6f8f4]">
      {/* Nav */}
      <header className="sticky top-0 z-40 bg-white/80 backdrop-blur border-b border-gray-100">
        <div className="max-w-6xl mx-auto flex items-center justify-between px-4 lg:px-8 h-16">
          <div className="flex items-center gap-2">
            <span className="flex items-center justify-center w-8 h-8 rounded-xl bg-green-600 text-white">
              <Leaf size={18} />
            </span>
            <span className="font-bold text-gray-900">ExpireSmart</span>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={() => onEnter('login')}>Sign in</Button>
            <Button onClick={() => onEnter('register')}>Create account</Button>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="max-w-6xl mx-auto px-4 lg:px-8 pt-14 lg:pt-20 pb-12 text-center">
        <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-green-100 text-green-700 text-xs font-semibold">
          <Sparkles size={13} /> AI-powered waste prevention
        </span>
        <h1 className="mt-5 text-4xl lg:text-6xl font-bold text-gray-900 leading-tight tracking-tight">
          Don't just track expiry.<br />
          <span className="text-green-600">Prevent the waste.</span>
        </h1>
        <p className="mt-5 text-lg text-gray-500 max-w-2xl mx-auto leading-relaxed">
          ExpireSmart watches your products, warns you before they expire, and shows you exactly what to
          do with them — so food and stock get used, not thrown away.
        </p>
        <div className="mt-8 flex items-center justify-center gap-3 flex-wrap">
          <Button onClick={() => onEnter('register')} className="!px-6 !py-3 !text-base">
            Get started free <ArrowRight size={17} />
          </Button>
          <Button variant="secondary" onClick={() => onEnter('login')} className="!px-6 !py-3 !text-base">
            I already have an account
          </Button>
        </div>
        <p className="mt-4 text-xs text-gray-400">Track Smarter. Rescue Earlier. Waste Less.</p>
      </section>

      {/* Who is it for */}
      <section className="max-w-6xl mx-auto px-4 lg:px-8 pb-12">
        <div className="grid md:grid-cols-2 gap-5">
          <button
            onClick={() => setDemo('household')}
            onMouseEnter={() => setDemo('household')}
            className={`text-left rounded-3xl border-2 p-7 transition ${demo === 'household' ? 'border-green-500 bg-white shadow-md' : 'border-gray-100 bg-white/60 hover:border-gray-200'}`}
          >
            <span className="flex items-center justify-center w-11 h-11 rounded-2xl bg-green-50 text-green-600">
              <Home size={22} />
            </span>
            <h2 className="mt-4 text-xl font-bold text-gray-900">For households</h2>
            <p className="mt-2 text-sm text-gray-500 leading-relaxed">
              Know what's in your fridge, freezer and pantry. Get a Use First list, log what you eat,
              auto-build your shopping list, and see how much money you saved by not throwing food away.
            </p>
            <ul className="mt-4 space-y-1.5 text-sm text-gray-600">
              <li className="flex items-center gap-2"><Bell size={14} className="text-green-500" /> Expiry alerts before it's too late</li>
              <li className="flex items-center gap-2"><Recycle size={14} className="text-green-500" /> Rescue ideas for anything nearing expiry</li>
              <li className="flex items-center gap-2"><BarChart3 size={14} className="text-green-500" /> Weekly waste & savings reports</li>
            </ul>
          </button>

          <button
            onClick={() => setDemo('business')}
            onMouseEnter={() => setDemo('business')}
            className={`text-left rounded-3xl border-2 p-7 transition ${demo === 'business' ? 'border-green-500 bg-white shadow-md' : 'border-gray-100 bg-white/60 hover:border-gray-200'}`}
          >
            <span className="flex items-center justify-center w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600">
              <Store size={22} />
            </span>
            <h2 className="mt-4 text-xl font-bold text-gray-900">For businesses</h2>
            <p className="mt-2 text-sm text-gray-500 leading-relaxed">
              Supermarkets, grocers, pharmacies, bakeries and restaurants. Track batches and lots, sell
              through a smart terminal that always moves the earliest-expiring stock first, and cut expiry losses.
            </p>
            <ul className="mt-4 space-y-1.5 text-sm text-gray-600">
              <li className="flex items-center gap-2"><ScanLine size={14} className="text-emerald-500" /> Barcode & GS1 batch scanning</li>
              <li className="flex items-center gap-2"><BarChart3 size={14} className="text-emerald-500" /> Risk scores, discounts & analytics</li>
              <li className="flex items-center gap-2"><Recycle size={14} className="text-emerald-500" /> Surplus rescue & impact reports</li>
            </ul>
          </button>
        </div>
      </section>

      {/* How it works */}
      <section className="bg-white border-y border-gray-100">
        <div className="max-w-6xl mx-auto px-4 lg:px-8 py-14">
          <h2 className="text-2xl lg:text-3xl font-bold text-gray-900 text-center">How it works</h2>
          <div className="mt-10 grid md:grid-cols-4 gap-6">
            {[
              { icon: <Leaf size={20} />, title: '1. Add your products', text: 'Type them in or scan the barcode. Add expiry dates and quantities.' },
              { icon: <Bell size={20} />, title: '2. Get warned early', text: 'Automatic alerts and a risk score for everything nearing expiry.' },
              { icon: <BrainCircuit size={20} />, title: '3. Ask Rescue My Stock', text: 'One tap shows uses, recipes, promotions or safe disposal for that product.' },
              { icon: <BarChart3 size={20} />, title: '4. Measure the impact', text: 'Weekly and monthly reports show what you rescued, wasted and saved.' },
            ].map((s) => (
              <div key={s.title} className="text-center">
                <span className="mx-auto flex items-center justify-center w-12 h-12 rounded-2xl bg-green-600 text-white shadow-sm shadow-green-600/30">
                  {s.icon}
                </span>
                <h3 className="mt-4 font-semibold text-gray-900">{s.title}</h3>
                <p className="mt-1.5 text-sm text-gray-500 leading-relaxed">{s.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Bottom CTA */}
      <section className="max-w-6xl mx-auto px-4 lg:px-8 py-14 text-center">
        <h2 className="text-2xl lg:text-3xl font-bold text-gray-900">Ready to waste less?</h2>
        <p className="mt-2 text-gray-500">Create a free household or business account in under a minute.</p>
        <div className="mt-6 flex justify-center gap-3 flex-wrap">
          <Button onClick={() => onEnter('register')} className="!px-6 !py-3 !text-base">Create account <ArrowRight size={17} /></Button>
          <Button variant="secondary" onClick={() => onEnter('login')} className="!px-6 !py-3 !text-base">Sign in</Button>
        </div>
        <p className="mt-14 text-xs text-gray-400">© {new Date().getFullYear()} ExpireSmart — Track Smarter. Rescue Earlier. Waste Less.</p>
      </section>
    </div>
  );
}
