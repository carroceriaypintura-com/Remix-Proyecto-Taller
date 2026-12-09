import { useState, useId, useEffect, useRef } from 'react';
import { Wrench, Upload, Trash2, MessageCircle, Check, AlertTriangle, RotateCcw, ArrowLeft, ArrowRight, Car, ShieldCheck } from 'lucide-react';
import './QuoteEstimator.css';
import { validateQuoteContact } from '../lib/quoteValidation';
import { Language } from '../types';
import { BUSINESS_INFO } from '../data/content';
import { trackLead } from '../lib/analytics';
import { subscribeToSiteContent, findServiceOverride, SiteContentOverride } from '../lib/siteContent';

interface QuoteEstimatorProps {
  lang: Language;
}

export const COMMON_SERVICES = [
  { id: 'facia', nameEs: 'Fascia / Defensa', nameEn: 'Bumper Repair & Paint', minMxn: 1800, maxMxn: 2600, badge: 'Popular' },
  { id: 'salpicadera', nameEs: 'Salpicadera / Puerta', nameEn: 'Fender / Door Repair', minMxn: 1700, maxMxn: 2400 },
  { id: 'cofre', nameEs: 'Cofre / Cajuela', nameEn: 'Hood / Trunk Panel', minMxn: 2200, maxMxn: 3200 },
  { id: 'pulido', nameEs: 'Pulido Espejo Genesis', nameEn: 'Mirror Polish Detailing', minMxn: 1500, maxMxn: 2800, badge: 'Genesis' },
  { id: 'ceramico', nameEs: 'Recubrimiento Cerámico 9H', nameEn: '9H Ceramic Coating', minMxn: 3500, maxMxn: 5500 },
  { id: 'faros', nameEs: 'Restauración de Faros (Par)', nameEn: 'Headlight Restoration', minMxn: 700, maxMxn: 1000 },
  { id: 'general', nameEs: 'Pintura General', nameEn: 'Complete Repaint', minMxn: 16000, maxMxn: 26000 },
  { id: 'chasis', nameEs: 'Hojalatería de Colisión', nameEn: 'Collision Bodywork', minMxn: 3000, maxMxn: 6500 },
];

const MAX_PHOTOS = 3;
const MAX_PHOTO_BYTES = 250 * 1024;

interface AttachedPhoto {
  file: File;
  preview: string;
}

interface SentQuote {
  quoteId: string | null;
  whatsappUrl: string;
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('No se pudo leer la foto.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo cargar la foto.'));
    img.src = src;
  });
}

// Reduce la foto a un tamaño apto para guardarla junto con la cotización
// (máx. 1000 px por el lado mayor, JPEG). Una foto de celular de 12 MP
// queda normalmente entre 80 y 180 KB después de este paso.
async function downscalePhoto(file: File): Promise<string> {
  const src = await fileToDataUrl(file);
  const img = await loadImage(src);
  const maxDim = 1000;
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No se pudo procesar la foto.');
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', 0.75);
}

export default function QuoteEstimator({ lang }: QuoteEstimatorProps) {
  const photoInputId = useId();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const es = lang === 'es';
  const goToStep = (next: 1 | 2 | 3) => {
    setStep(next);
    requestAnimationFrame(() => stepHeading.current?.focus());
  };
  const [selectedService, setSelectedService] = useState<string>('facia');
  const [vehicleModel, setVehicleModel] = useState('');
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [damageNotes, setDamageNotes] = useState('');
  const [attachedPhotos, setAttachedPhotos] = useState<AttachedPhoto[]>([]);
  const [errors, setErrors] = useState<{ vehicle?: string; phone?: string; photos?: string }>({});
  const [sending, setSending] = useState(false);
  const [saveWarning, setSaveWarning] = useState<string | null>(null);
  const [popupBlocked, setPopupBlocked] = useState(false);
  const [sent, setSent] = useState<SentQuote | null>(null);
  // Precios editados desde el panel de administración (site_content/general).
  // Si no hay nada guardado o la lectura falla, se usan los precios fijos.
  const [contentOverride, setContentOverride] = useState<SiteContentOverride | null>(null);
  useEffect(() => subscribeToSiteContent(setContentOverride), []);
  const services = COMMON_SERVICES.map((s) => {
    const o = findServiceOverride(contentOverride?.services, s.id);
    if (!o) return s;
    return {
      ...s,
      nameEs: o.title ?? s.nameEs,
      minMxn: o.minMxn ?? s.minMxn,
      maxMxn: o.maxMxn ?? s.maxMxn,
    };
  });
  const activeService = services.find((s) => s.id === selectedService) || services[0];
  const usdMin = Math.round(activeService.minMxn / 18.5);
  const usdMax = Math.round(activeService.maxMxn / 18.5);

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    const room = MAX_PHOTOS - attachedPhotos.length;
    if (room <= 0) {
      setErrors((prev) => ({ ...prev, photos: lang === 'es' ? `Máximo ${MAX_PHOTOS} fotos por cotización.` : `Maximum ${MAX_PHOTOS} photos per quote.` }));
      e.target.value = '';
      return;
    }
    const picked = Array.from(files).slice(0, room);
    if (files.length > room) {
      setErrors((prev) => ({ ...prev, photos: lang === 'es' ? `Solo se tomaron las primeras ${MAX_PHOTOS} fotos.` : `Only the first ${MAX_PHOTOS} photos were kept.` }));
    } else {
      setErrors((prev) => ({ ...prev, photos: undefined }));
    }
    const added: AttachedPhoto[] = picked.map((file) => ({ file, preview: URL.createObjectURL(file) }));
    setAttachedPhotos((prev) => [...prev, ...added]);
    e.target.value = '';
  };

  const removePhoto = (idx: number) => {
    setAttachedPhotos((prev) => {
      const removed = prev[idx];
      if (removed) URL.revokeObjectURL(removed.preview);
      return prev.filter((_, i) => i !== idx);
    });
  };

  const handleSendWhatsApp = async () => {
    if (sending || sent) return;
    setSaveWarning(null);
    setPopupBlocked(false);

    const nextErrors = validateQuoteContact(vehicleModel, clientPhone, lang);
    const vehicle = vehicleModel.trim();
    setErrors((prev) => ({ ...prev, ...nextErrors }));
    if (nextErrors.vehicle || nextErrors.phone) return;

    setSending(true);
    let quoteId: string | null = null;
    let photoCount = 0;
    try {
      // Reducir las fotos antes de enviarlas para que quepan en la solicitud.
      const photoData: string[] = [];
      let skippedPhotos = 0;
      for (const photo of attachedPhotos) {
        try {
          const dataUrl = await downscalePhoto(photo.file);
          const approxBytes = Math.round((dataUrl.length * 3) / 4);
          if (approxBytes > MAX_PHOTO_BYTES) {
            skippedPhotos += 1;
            continue;
          }
          photoData.push(dataUrl);
        } catch {
          skippedPhotos += 1;
        }
      }
      if (skippedPhotos > 0) {
        setErrors((prev) => ({
          ...prev,
          photos: lang === 'es'
            ? `${skippedPhotos} foto(s) no se pudieron adjuntar por su tamaño.`
            : `${skippedPhotos} photo(s) could not be attached because of their size.`,
        }));
      }
      photoCount = photoData.length;

      // Guardar la cotización en el sistema ANTES de abrir WhatsApp.
      // Si el guardado falla, no se bloquea el envío: se avisa y se
      // sigue a WhatsApp con los datos.
      const response = await fetch('/api/quote', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientName: clientName.trim(),
          clientPhone: clientPhone.trim(),
          vehicle,
          serviceId: activeService.id,
          estimatedRange: `$${activeService.minMxn.toLocaleString()} - $${activeService.maxMxn.toLocaleString()} MXN`,
          description: damageNotes.trim(),
          photos: photoData.map((data, i) => ({ name: attachedPhotos[i]?.file.name || `foto-${i + 1}.jpg`, data })),
        }),
      });
      const result = await response.json().catch(() => null);
      if (response.ok && result?.ok) {
        quoteId = result.quoteId as string;
      } else {
        setSaveWarning(
          lang === 'es'
            ? 'No se pudo guardar tu solicitud en el sistema, pero puedes enviarla por WhatsApp con el botón de abajo.'
            : 'Your request could not be saved in our system, but you can still send it via WhatsApp with the button below.'
        );
      }
    } catch {
      setSaveWarning(
        lang === 'es'
          ? 'No se pudo guardar tu solicitud en el sistema, pero puedes enviarla por WhatsApp con el botón de abajo.'
          : 'Your request could not be saved in our system, but you can still send it via WhatsApp with the button below.'
      );
    }

    const photoLine =
      photoCount > 0
        ? `\n*Fotos:* ${photoCount} foto(s) adjunta(s) en la solicitud web, visibles en el panel del taller.`
        : '';
    const text =
`*SOLICITUD DE VALORACIÓN - CARROCERÍA Y PINTURA NOGALES*
---------------------------------------${quoteId ? `\n*Folio web:* ${quoteId}` : ''}
*Cliente:* ${clientName.trim() || 'Cliente web'}
*Teléfono:* ${clientPhone.trim()}
*Servicio solicitado:* ${activeService.nameEs}
*Vehículo:* ${vehicle}
*Estimado orientativo:* $${activeService.minMxn.toLocaleString()} - $${activeService.maxMxn.toLocaleString()} MXN (Aprox. $${usdMin} - $${usdMax} USD)
Precio final sujeto a revisión física del vehículo.
*Detalles:* ${damageNotes.trim() || 'Sin notas'}${photoLine}
---------------------------------------
_Hola, envío mis datos para una valoración personalizada de mi auto en José Zazueta #16, Los Encinos._`;

    const url = `https://wa.me/${BUSINESS_INFO.whatsappNumber}?text=${encodeURIComponent(text)}`;
    const opened = window.open(url, '_blank');
    if (!opened) setPopupBlocked(true);
    trackLead(activeService.id, activeService.minMxn);
    setSent({ quoteId, whatsappUrl: url });
    setSending(false);
  };

  const resetForm = () => {
    attachedPhotos.forEach((p) => URL.revokeObjectURL(p.preview));
    setAttachedPhotos([]);
    setVehicleModel('');
    setClientName('');
    setClientPhone('');
    setDamageNotes('');
    setErrors({});
    setSaveWarning(null);
    setPopupBlocked(false);
    setSent(null);
    goToStep(1);
  };

  const reviewDetails = () => {
    const nextErrors = validateQuoteContact(vehicleModel, clientPhone, lang);
    setErrors((prev) => ({ ...prev, vehicle: nextErrors.vehicle, phone: nextErrors.phone }));
    if (nextErrors.vehicle || nextErrors.phone) {
      requestAnimationFrame(() => document.getElementById(`${photoInputId}-${nextErrors.vehicle ? 'vehicle' : 'phone'}`)?.focus());
      return;
    }
    goToStep(3);
  };
  const titles = es
    ? ['¿Qué necesita tu auto?', 'Cuéntanos los detalles.', 'Tu auto, en buenas manos.']
    : ['What does your car need?', 'Tell us the details.', 'Your car is in good hands.'];
  const steps = es ? ['Servicio', 'Tu vehículo', 'Tu estimado'] : ['Service', 'Your vehicle', 'Your estimate'];

  return (
    <section id="cotizador" className="quote-estimator" aria-labelledby={`${photoInputId}-title`}>
      <div className="quote-layout">
        <div className="quote-intro">
          <span className="quote-eyebrow">{es ? 'CARROCERÍA Y PINTURA NOGALES' : 'NOGALES AUTO BODY & PAINT'}</span>
          <h2 id={`${photoInputId}-title`}>{es ? 'Un cotizador con carácter.' : 'An estimate with character.'}</h2>
          <p>{es ? 'Dale a tu auto el cuidado que merece. Elige tu servicio y recibe un estimado sin compromiso.' : 'Give your car the care it deserves. Choose a service and get a no-obligation estimate.'}</p>
          <div className="quote-intro-note"><ShieldCheck aria-hidden="true" /><span>{es ? 'Tu próximo gran cambio empieza aquí.' : 'Your next great transformation starts here.'}</span></div>
        </div>
        <div className="quote-device">
          <header className="quote-topbar">
            <button type="button" className="quote-round" disabled={step === 1 || sending} onClick={() => goToStep(step === 3 ? 2 : 1)} aria-label={es ? 'Paso anterior' : 'Previous step'}><ArrowLeft aria-hidden="true" /></button>
            <div><span>{es ? 'CARROCERÍA Y PINTURA' : 'AUTO BODY & PAINT'}</span><strong>{es ? 'Tu cotización' : 'Your estimate'}</strong></div>
            <span className="quote-count">0{step}</span>
          </header>
          <ol className="quote-progress" aria-label={es ? 'Progreso de cotización' : 'Estimate progress'}>
            {steps.map((label, i) => <li key={label} aria-current={step === i + 1 ? 'step' : undefined} className={i < step ? 'is-active' : ''}><span className="sr-only">{i + 1}. {label}</span></li>)}
          </ol>
          <h3 ref={stepHeading} tabIndex={-1} className="quote-step-title">{titles[step - 1]}</h3>
          <p className="quote-step-description">{step === 1 ? (es ? 'Elige el servicio que quieres cotizar.' : 'Choose the service you want to estimate.') : step === 2 ? (es ? 'Todo listo para revisar tu caso.' : 'Let’s get ready to review your case.') : (es ? activeService.nameEs : activeService.nameEn)}</p>
          {sent && (
            <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 sm:p-5 space-y-3" role="status">
              <div className="flex items-start gap-3">
                <span className="shrink-0 w-9 h-9 rounded-full bg-emerald-500 text-black flex items-center justify-center">
                  <Check className="w-5 h-5" />
                </span>
                <div>
                  <div className="text-sm sm:text-base font-bold text-white">
                    {lang === 'es' ? '¡Solicitud enviada!' : 'Request sent!'}
                  </div>
                  <p className="text-xs sm:text-sm text-neutral-300 mt-1 leading-relaxed">
                    {lang === 'es'
                      ? 'Tu solicitud quedó registrada y se abrió WhatsApp con tus datos. Te contestamos por WhatsApp.'
                      : 'Your request was registered and WhatsApp opened with your details. We will reply on WhatsApp.'}
                  </p>
                  {sent.quoteId && (
                    <p className="text-xs text-emerald-300 font-semibold mt-1">
                      {lang === 'es' ? 'Folio web:' : 'Web reference:'} {sent.quoteId}
                    </p>
                  )}
                </div>
              </div>
              {saveWarning && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{saveWarning}</span>
                </div>
              )}
              {popupBlocked && (
                <a
                  href={sent.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="action-pill action-green w-full"
                >
                  <MessageCircle className="w-4 h-4 fill-neutral-950" />
                  <span>{lang === 'es' ? 'Abrir WhatsApp con mis datos' : 'Open WhatsApp with my details'}</span>
                </a>
              )}
              <button
                type="button"
                onClick={resetForm}
                className="inline-flex items-center gap-2 text-xs font-semibold text-neutral-300 hover:text-white underline underline-offset-4 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                {lang === 'es' ? 'Hacer otra cotización' : 'Start another quote'}
              </button>
            </div>
          )}


          <form onSubmit={(event) => { event.preventDefault(); if (step === 1) goToStep(2); else if (step === 2) reviewDetails(); else void handleSendWhatsApp(); }} noValidate>
            {step === 1 && <fieldset className="quote-services"><legend className="sr-only">{es ? 'Selecciona un servicio' : 'Choose a service'}</legend>
              {services.map((service) => <button key={service.id} type="button" className={`quote-service ${selectedService === service.id ? 'is-selected' : ''}`} aria-pressed={selectedService === service.id} onClick={() => setSelectedService(service.id)}>
                <Wrench aria-hidden="true" />
                {selectedService === service.id && <Check aria-hidden="true" className="quote-service-check" />}
                <span>{es ? service.nameEs : service.nameEn}</span>
              </button>)}
            </fieldset>}
            {step === 2 && <div className="quote-fields">
              <div><label htmlFor={`${photoInputId}-vehicle`}>{es ? 'Vehículo · marca, modelo y año *' : 'Vehicle · make, model and year *'}</label>
                <div className="quote-vehicle-input"><Car aria-hidden="true" /><input id={`${photoInputId}-vehicle`} value={vehicleModel} maxLength={50} required placeholder={es ? 'Ej. Honda Civic 2020' : 'e.g. Honda Civic 2020'} aria-invalid={Boolean(errors.vehicle)} aria-describedby={errors.vehicle ? `${photoInputId}-vehicle-error` : undefined} onChange={(e) => { setVehicleModel(e.target.value); setErrors((prev) => ({ ...prev, vehicle: undefined })); }} /></div>
                {errors.vehicle && <p id={`${photoInputId}-vehicle-error`} className="quote-error" role="alert">{errors.vehicle}</p>}
              </div>
              <div><label htmlFor={`${photoInputId}-name`}>{es ? 'Tu nombre' : 'Your name'}</label><input id={`${photoInputId}-name`} autoComplete="name" value={clientName} placeholder={es ? '¿Cómo te llamas?' : 'What’s your name?'} onChange={(e) => setClientName(e.target.value)} /></div>
              <div><label htmlFor={`${photoInputId}-phone`}>{es ? 'Teléfono o WhatsApp *' : 'Phone or WhatsApp *'}</label><input id={`${photoInputId}-phone`} type="tel" autoComplete="tel" required value={clientPhone} placeholder={es ? 'Tu número de contacto' : 'Your contact number'} aria-invalid={Boolean(errors.phone)} aria-describedby={errors.phone ? `${photoInputId}-phone-error` : undefined} onChange={(e) => { setClientPhone(e.target.value); setErrors((prev) => ({ ...prev, phone: undefined })); }} />
                {errors.phone && <p id={`${photoInputId}-phone-error`} className="quote-error" role="alert">{errors.phone}</p>}
              </div>
              <div><div className="quote-photo-heading"><label htmlFor={photoInputId}>{es ? 'Fotos del daño' : 'Damage photos'}</label><span>{es ? 'Opcional' : 'Optional'}</span></div>
                <label className="quote-upload" htmlFor={photoInputId}><Upload aria-hidden="true" /><span><strong>{es ? 'Adjuntar fotos' : 'Attach photos'}</strong><small>{es ? 'Hasta 3 imágenes de tu auto' : 'Up to 3 images of your car'}</small></span><span aria-hidden="true">+</span></label>
                <input id={photoInputId} type="file" accept="image/*" multiple onChange={handlePhotoUpload} className="quote-file-input" />
                {errors.photos && <p role="alert" className="quote-error">{errors.photos}</p>}
              </div>
          {attachedPhotos.length > 0 && (
            <div className="flex gap-2.5 overflow-x-auto py-1">
              {attachedPhotos.map((photo, i) => (
                <div key={i} className="relative w-16 h-16 rounded-xl overflow-hidden border border-white/10 shrink-0 shadow-md">
                  <img src={photo.preview} alt={`Foto ${i + 1}`} className="w-full h-full object-cover" />
                  <button
                    type="button"
                    onClick={() => removePhoto(i)}
                    aria-label={lang === 'es' ? `Quitar foto ${i + 1}` : `Remove photo ${i + 1}`}
                    className="absolute top-1 right-1 bg-black/80 hover:bg-rose-600 text-white p-1 rounded-full transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}


              <p className="quote-required-note">{es ? '* Datos necesarios para tu cotización.' : '* Required for your estimate.'}</p>
            </div>}
            {step === 3 && <div className="quote-review">
              <div className="quote-dial"><div><span>{es ? 'RANGO ESTIMADO' : 'ESTIMATED RANGE'}</span><strong>${activeService.minMxn.toLocaleString()}</strong><b>{es ? 'a' : 'to'} ${activeService.maxMxn.toLocaleString()} MXN</b><small>{es ? 'Precio orientativo' : 'Indicative price'}</small></div></div>
              <p className="quote-usd">{es ? 'Aprox.' : 'Approx.'} ${usdMin} – ${usdMax} USD</p>
              <div className="quote-assurances"><p><Check aria-hidden="true" />{es ? 'Presupuesto sin compromiso' : 'No-obligation estimate'}</p><p><ShieldCheck aria-hidden="true" />{es ? 'Garantía por escrito' : 'Written warranty'}</p></div>
              <p className="quote-disclaimer">{es ? 'Precio final sujeto a revisión física del vehículo.' : 'Final price subject to physical inspection of the vehicle.'}</p>
              <div className="quote-review-details"><Car aria-hidden="true" /><span>{vehicleModel}<small>{clientPhone} · {attachedPhotos.length} {es ? 'foto(s)' : 'photo(s)'}</small></span><button type="button" disabled={sending} onClick={() => goToStep(2)}>{es ? 'Editar' : 'Edit'}</button></div>
            </div>}
            <footer className="quote-step-footer">
              <p>0{step} / {steps[step - 1]}</p>
              <button type="submit" className="quote-primary" disabled={sending || (step === 3 && Boolean(sent))}>
                <span>{step === 1 ? (es ? 'Continuar' : 'Continue') : step === 2 ? (es ? 'Ver mi estimado' : 'See my estimate') : sending ? (es ? 'Guardando…' : 'Saving…') : sent ? (es ? 'Solicitud enviada' : 'Request sent') : (es ? 'Enviar por WhatsApp' : 'Send via WhatsApp')}</span>{step === 3 ? <MessageCircle aria-hidden="true" /> : <ArrowRight aria-hidden="true" />}
              </button>
            </footer>
          </form>
        </div>
      </div>
    </section>
  );
}
