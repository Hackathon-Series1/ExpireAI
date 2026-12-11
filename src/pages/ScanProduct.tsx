import { useCallback, useRef, useState } from 'react';
import { ScanLine, Camera, Keyboard, CheckCircle2, AlertTriangle, Plus } from 'lucide-react';
import { Card, Button, Field, inputClass, Alert, Badge, useToast } from '@/components/ui';
import type { Inventory } from '@/lib/useInventory';
import { parseGS1, getExpiryInfo, RISK_STYLES } from '@/lib/intelligence';
import { CATEGORIES, UNITS } from '@/lib/types';

let zxingModule: typeof import('@zxing/library') | null = null;
async function decodeImageWithZXing(dataUrl: string): Promise<string | null> {
  if (!zxingModule) {
    zxingModule = await import('@zxing/library');
  }
  const image = new Image();
  image.src = dataUrl;
  await new Promise((res, rej) => { image.onload = res; image.onerror = rej; });
  const reader = new zxingModule.BrowserMultiFormatReader();
  try {
    const result = await reader.decodeFromImage(image);
    return result?.getText?.() ?? null;
  } catch {
    return null;
  }
}

type ScanState = 'idle' | 'camera' | 'decoding' | 'result';

interface BarcodeDetection {
  rawValue: string;
}

interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<BarcodeDetection[]>;
}

type BarcodeDetectorConstructor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;

export function ScanProductPage({ inv }: { inv: Inventory }) {
  const { showToast } = useToast();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectorRef = useRef<BarcodeDetectorLike | null>(null);
  const rafRef = useRef<number | null>(null);
  const [state, setState] = useState<ScanState>('idle');
  const [manualBarcode, setManualBarcode] = useState('');
  const [scanned, setScanned] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ReturnType<typeof parseGS1> | null>(null);
  const [cameraError, setCameraError] = useState('');

  const [name, setName] = useState('');
  const [category, setCategory] = useState('Packaged foods');
  const [brand, setBrand] = useState('');
  const [barcode, setBarcode] = useState('');
  const [unit, setUnit] = useState('pcs');
  const [batchNumber, setBatchNumber] = useState('');
  const [expiry, setExpiry] = useState('');
  const [qty, setQty] = useState('1');
  const [cost, setCost] = useState('');
  const [price, setPrice] = useState('');
  const [isMedicine, setIsMedicine] = useState(false);

  const handleBarcode = useCallback((raw: string) => {
    const cleaned = raw.trim();
    if (!cleaned) return;
    const gs1 = parseGS1(cleaned);
    setParsed(gs1);
    setScanned(cleaned);
    setState('result');

    const gtin = gs1.gtin ? (gs1.gtin.length === 14 ? gs1.gtin.replace(/^0+/, '') : gs1.gtin) : null;
    const match = inv.rows.find((r) =>
      r.product.barcode && (r.product.barcode === cleaned || (gtin && r.product.barcode.replace(/^0+/, '') === gtin)),
    );

    if (match) {
      setName(match.product.name);
      setCategory(match.product.category);
      setBrand(match.product.brand ?? '');
      setUnit(match.product.unit);
      setIsMedicine(match.product.is_medicine);
      setBarcode(match.product.barcode ?? '');
    } else {
      setName('');
      setBarcode(gtin ?? cleaned.replace(/[()]/g, '').slice(0, 40));
    }
    setBatchNumber(gs1.batchNumber ?? '');
    if (gs1.expiryDate) setExpiry(gs1.expiryDate);
  }, [inv.rows]);

  const stopCamera = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    detectorRef.current = null;
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const startCamera = useCallback(async () => {
    setCameraError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setState('camera');

      const DetectorCtor = (window as Window & { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector;
      if (DetectorCtor) {
        detectorRef.current = new DetectorCtor({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code', 'data_matrix'] });
      }

      const tick = async () => {
        if (!streamRef.current) return;
        try {
          if (detectorRef.current && videoRef.current && videoRef.current.readyState >= 2) {
            const codes = await detectorRef.current.detect(videoRef.current);
            if (codes?.length > 0 && codes[0].rawValue) {
              stopCamera();
              handleBarcode(codes[0].rawValue);
              return;
            }
          }
          rafRef.current = requestAnimationFrame(() => { void tick(); });
        } catch {
          rafRef.current = requestAnimationFrame(() => { void tick(); });
        }
      };
      void tick();
    } catch {
      setCameraError('Camera unavailable or permission denied. Use manual entry or upload a photo of the barcode instead.');
      setState('idle');
    }
  }, [handleBarcode, stopCamera]);

  const onFileCapture = async (file: File) => {
    setCameraError('');
    setState('decoding');
    try {
      const dataUrl = await new Promise<string>((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(r.result as string);
        r.onerror = rej;
        r.readAsDataURL(file);
      });
      let text = '';
      if ('BarcodeDetector' in window) {
        try {
          const img = new Image();
          img.src = dataUrl;
          await new Promise((r) => { img.onload = r; });
          const DetectorCtor = (window as Window & { BarcodeDetector?: BarcodeDetectorConstructor }).BarcodeDetector;
          if (!DetectorCtor) throw new Error('BarcodeDetector unavailable');
          const det = new DetectorCtor();
          const codes = await det.detect(img);
          text = codes?.[0]?.rawValue ?? '';
        } catch { /* fall through to zxing */ }
      }
      if (!text) {
        text = (await decodeImageWithZXing(dataUrl)) ?? '';
      }
      if (text) {
        handleBarcode(text);
      } else {
        setCameraError('No barcode detected in the image. Try a closer, well-lit photo, or enter the code manually.');
        setState('idle');
      }
    } catch {
      setCameraError('Could not read that image. Enter the barcode manually instead.');
      setState('idle');
    }
  };

  const submit = async () => {
    if (!name.trim()) { showToast('error', 'Product name is required'); return; }
    if (!expiry) { showToast('error', 'Expiry date is required'); return; }
    const res = await inv.addProduct({
      name, category, brand, barcode: barcode || undefined, unit, isMedicine,
      minThreshold: 2,
      batch: {
        batchNumber, expiryDate: expiry, quantity: Number(qty),
        purchasePrice: Number(cost) || 0, sellingPrice: Number(price) || 0,
      },
    });
    if (res.error) { showToast('error', res.error); return; }
    showToast('success', `${name.trim()} added with batch info`);
    setName(''); setBrand(''); setBatchNumber(''); setExpiry(''); setQty('1');
    setCost(''); setPrice(''); setIsMedicine(false); setBarcode('');
    setScanned(null); setParsed(null); setState('idle');
  };

  const expiryInfo = expiry ? getExpiryInfo(expiry) : null;

  return (
    <div className="max-w-2xl space-y-4">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Scan Product</h1>
        <p className="text-sm text-gray-500">
          Scan product barcodes to identify items quickly. Regular EAN/UPC barcodes identify the product only —
          expiry and batch details must be entered manually unless the code is a GS1 2D code with dates encoded.
        </p>
      </div>

      <Card>
        <div className="flex items-center gap-2 mb-4">
          <button
            onClick={() => { stopCamera(); setState('idle'); }}
            className={`px-3 py-2 rounded-xl text-sm font-medium flex items-center gap-2 transition ${state === 'idle' ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-600'}`}
          >
            <Keyboard size={16} /> Manual / photo
          </button>
          <button
            onClick={() => { void startCamera(); }}
            className={`px-3 py-2 rounded-xl text-sm font-medium flex items-center gap-2 transition ${state === 'camera' ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-600'}`}
          >
            <Camera size={16} /> Camera scan
          </button>
        </div>

        {state === 'camera' && (
          <div className="relative rounded-xl overflow-hidden bg-black aspect-video mb-4">
            <video ref={videoRef} className="w-full h-full object-cover" muted playsInline />
            <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
              <div className="w-3/4 h-24 border-2 border-green-400 rounded-lg opacity-80" />
            </div>
            <Button variant="danger" className="absolute bottom-3 right-3" onClick={() => { stopCamera(); setState('idle'); }}>Stop</Button>
          </div>
        )}

        {(state === 'idle' || state === 'result') && (
          <div className="space-y-4">
            <Field label="Enter barcode manually">
              <div className="flex gap-2">
                <input
                  className={inputClass}
                  value={manualBarcode}
                  onChange={(e) => setManualBarcode(e.target.value)}
                  placeholder="e.g. 5901234123457 or (01)09506000134352(17)261201(10)ABC123"
                />
                <Button onClick={() => handleBarcode(manualBarcode)} disabled={!manualBarcode.trim()}>
                  <ScanLine size={16} /> Look up
                </Button>
              </div>
            </Field>
            <label className="block">
              <span className="block text-sm font-medium text-gray-700 mb-1">…or upload a barcode photo</span>
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="block w-full text-sm text-gray-500 file:mr-3 file:px-4 file:py-2 file:rounded-xl file:border-0 file:bg-gray-100 file:text-gray-700 hover:file:bg-gray-200"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFileCapture(f); }}
              />
            </label>
          </div>
        )}

        {cameraError && <div className="mt-3"><Alert kind="error">{cameraError}</Alert></div>}
      </Card>

      {scanned && (
        <Card className="border-green-200 bg-green-50/50">
          <div className="flex items-start gap-2">
            <CheckCircle2 size={18} className="text-green-600 mt-0.5 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-semibold text-gray-900">Barcode captured: <span className="font-mono">{scanned}</span></div>
              {parsed?.expiryDate ? (
                <div className="text-xs text-gray-600 mt-1">
                  GS1 data parsed — batch: {parsed.batchNumber ?? 'not encoded'}, expiry: <strong>{parsed.expiryDate}</strong>
                  {parsed.productionDate ? `, produced: ${parsed.productionDate}` : ''}
                </div>
              ) : (
                <div className="text-xs text-gray-500 mt-1 flex items-start gap-1">
                  <AlertTriangle size={13} className="mt-0.5 shrink-0 text-amber-500" />
                  Standard product barcode — no expiry encoded. Enter batch and expiry manually below.
                </div>
              )}
            </div>
          </div>
        </Card>
      )}

      {scanned && (
        <Card>
          <h2 className="font-semibold text-gray-900 mb-4 flex items-center gap-2"><Plus size={16} /> Product details</h2>
          <div className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Product name">
                <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Greek yogurt 500g" />
              </Field>
              <Field label="Category">
                <select className={inputClass} value={category} onChange={(e) => setCategory(e.target.value)}>
                  {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </Field>
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              <Field label="Brand">
                <input className={inputClass} value={brand} onChange={(e) => setBrand(e.target.value)} />
              </Field>
              <Field label="Unit">
                <select className={inputClass} value={unit} onChange={(e) => setUnit(e.target.value)}>
                  {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                </select>
              </Field>
              <Field label="Batch / lot number">
                <input className={inputClass} value={batchNumber} onChange={(e) => setBatchNumber(e.target.value)} />
              </Field>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <Field label="Expiry date">
                <input type="date" className={inputClass} value={expiry} onChange={(e) => setExpiry(e.target.value)} />
              </Field>
              <Field label="Quantity">
                <input type="number" min="0" step="any" className={inputClass} value={qty} onChange={(e) => setQty(e.target.value)} />
              </Field>
            </div>
            <div className="grid sm:grid-cols-3 gap-3">
              <Field label="Purchase price/unit">
                <input type="number" min="0" step="any" className={inputClass} value={cost} onChange={(e) => setCost(e.target.value)} />
              </Field>
              <Field label="Selling price/unit">
                <input type="number" min="0" step="any" className={inputClass} value={price} onChange={(e) => setPrice(e.target.value)} />
              </Field>
              <label className="flex items-center gap-2 mt-6 text-sm text-gray-700">
                <input type="checkbox" checked={isMedicine} onChange={(e) => setIsMedicine(e.target.checked)} className="w-4 h-4 accent-green-600" />
                Medicine
              </label>
            </div>
            {expiryInfo && (
              <Badge className={RISK_STYLES[expiryInfo.level].badge}>{expiryInfo.label}</Badge>
            )}
            <Button className="w-full" onClick={submit}><Plus size={16} /> Add to inventory</Button>
          </div>
        </Card>
      )}
    </div>
  );
}
