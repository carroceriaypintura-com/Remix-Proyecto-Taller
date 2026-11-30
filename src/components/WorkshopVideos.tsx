import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Play, X, Film } from 'lucide-react';
import { Language } from '../types';
import { WORKSHOP_VIDEOS } from '../data/content';
import { subscribeToWorkshopVideos, AdminWorkshopVideo } from '../lib/siteContent';

export default function WorkshopVideos({ lang }: { lang: Language }) {
  // Videos agregados por el admin desde el panel (colección workshop_videos).
  // Si la lectura falla o no hay nada, se muestran solo los videos fijos.
  const [adminVideos, setAdminVideos] = useState<AdminWorkshopVideo[]>([]);
  const [open, setOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => subscribeToWorkshopVideos(setAdminVideos), []);
  const videos = [
    ...adminVideos.map((v) => ({
      id: `admin-${v.id}`,
      src: v.url,
      title: v.title || 'Video del taller',
      titleEn: v.title || 'Workshop video',
      desc: '',
      descEn: '',
    })),
    ...WORKSHOP_VIDEOS,
  ];
  // 4 videos principales: los 4 primeros de WORKSHOP_VIDEOS (Yukon Denali
  // blanca, Toyota rojo, Mustang/Challenger y detallado de auto negro).
  // El resto va dentro de la biblioteca de videos.
  const previews = WORKSHOP_VIDEOS.slice(0, 4);

  useEffect(() => {
    if (!open) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const close = () => setOpen(false);

  return (
    <section id="videos" className="py-8 sm:py-12 border-b border-white/10 glass-band">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <h2 className="text-2xl sm:text-3xl font-bold flex items-center gap-2">
              <Play className="text-amber-400" aria-hidden="true" />
              {lang === 'es' ? 'Videos del taller' : 'Workshop videos'}
            </h2>
            <p className="text-xs sm:text-sm text-neutral-400 mt-1">
              {lang === 'es'
                ? 'Nuestros trabajos en video, directo del taller.'
                : 'Our work on video, straight from the workshop.'}
            </p>
          </div>
          <button type="button" onClick={() => setOpen(true)} className="action-pill svc-btn">
            <Film aria-hidden="true" />{lang === 'es' ? `Abrir biblioteca de videos (${videos.length} videos)` : `Open video library (${videos.length} videos)`}
          </button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-4">
          {previews.map((preview) => (
            <figure key={preview.id} className="overflow-hidden rounded-xl border border-white/15 bg-black text-left">
              <video
                src={preview.src}
                muted
                loop
                playsInline
                controls
                preload="metadata"
                className="aspect-[9/16] w-full object-cover"
              />
              <figcaption className="px-2 sm:px-3 py-2 text-[10px] sm:text-sm text-neutral-200">
                {lang === 'es' ? preview.title : preview.titleEn}
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
      {open && createPortal(
        <div className="fixed inset-0 z-[70] bg-black/90 p-2 sm:p-6 flex items-center justify-center" onClick={close}>
          <div id="video-library" role="dialog" aria-modal="true" aria-labelledby="videos-title" className="w-full max-w-5xl max-h-[94dvh] overflow-y-auto rounded-2xl border border-white/15 bg-[#131823]" onClick={(event) => event.stopPropagation()}>
            <div className="sticky top-0 z-10 flex items-center justify-between gap-2 p-3 sm:p-4 bg-[#131823] border-b border-white/10">
              <h3 id="videos-title" className="font-bold text-sm sm:text-lg">{lang === 'es' ? `Biblioteca de videos · ${videos.length} videos` : `Video library · ${videos.length} videos`}</h3>
              <button ref={closeRef} type="button" onClick={close} aria-label="Cerrar videos" className="action-pill action-rose !px-3"><X aria-hidden="true" /><span className="hidden sm:inline">Cerrar</span></button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3 sm:p-4">
              {videos.map((item) => (
                <figure key={item.id} className="overflow-hidden rounded-xl border border-white/15 bg-black text-left">
                  <video
                    src={item.src}
                    muted
                    loop
                    playsInline
                    controls
                    preload="metadata"
                    className="aspect-[9/16] w-full object-cover"
                  />
                  <figcaption className="px-2 sm:px-3 py-2 text-[10px] sm:text-sm text-neutral-200">
                    {lang === 'es' ? item.title : item.titleEn}
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </div>, document.body
      )}
    </section>
  );
}
