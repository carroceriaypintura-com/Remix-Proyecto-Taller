// Localizador de Google Maps (Locator Plus) del taller.
//
// La clave de API NO está en este archivo ni en ningún otro del repo.
// Se lee en tiempo de build de la variable de entorno
// VITE_GOOGLE_MAPS_API_KEY (Vercel > Settings > Environment Variables,
// entornos Production, Preview y Development). Si la variable no está
// definida, se muestra el mapa estándar sin clave en lugar del localizador.
import { useEffect, useRef, useState } from 'react';

// Configuración del localizador (Quick Builder) del taller, sin la clave.
const LOCATOR_CONFIGURATION = {
  locations: [
    {
      title: 'Taller de Carrocería y Pintura',
      address1: 'José Zazueta 16',
      address2: 'Nogales, Son., Mexico',
      coords: { lat: 31.2988874, lng: -110.9549794 },
      placeId: 'ChIJ7b8QWwBT0YRpcZTL6tPjZ8',
      actions: [
        {
          label: 'Book appointment',
          defaultUrl: 'https://www.carroceriaypintura.com/',
        },
      ],
    },
  ],
  mapOptions: {
    center: { lat: 31.2988874, lng: -110.9549794 },
    fullscreenControl: true,
    mapTypeControl: false,
    streetViewControl: false,
    zoom: 16,
    zoomControl: true,
    maxZoom: 18,
    mapId: '',
  },
  capabilities: {
    input: true,
    autocomplete: true,
    directions: false,
    distanceMatrix: true,
    details: false,
    actions: true,
  },
};

type LocatorElement = HTMLElement & {
  configureFromQuickBuilder: (configuration: unknown) => void;
};

const GMX_STYLES = `
  .store-locator-host gmpx-store-locator {
    width: 100%;
    height: 100%;
    --gmpx-color-surface: #18181b;
    --gmpx-color-on-surface: #f4f4f5;
    --gmpx-color-on-surface-variant: #a1a1aa;
    --gmpx-color-primary: #f59e0b;
    --gmpx-color-outline: #27272a;
    --gmpx-fixed-panel-width-row-layout: 22em;
    --gmpx-fixed-panel-height-column-layout: 50%;
    --gmpx-font-family-base: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    --gmpx-font-family-headings: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    --gmpx-font-size-base: 0.875rem;
    --gmpx-hours-color-open: #22c55e;
    --gmpx-hours-color-closed: #ef4444;
    --gmpx-rating-color: #f59e0b;
    --gmpx-rating-color-empty: #3f3f46;
  }
`;

const FALLBACK_MAP_URL =
  'https://www.google.com/maps/place/Taller+de+Carrocer%C3%ADa+y+Pintura/@31.2988874,-110.9549794,19z/data=!3m1!4b1!4m6!3m5!1s0x86d153005b10bfed:0x3f274fab2f53c6a5!8m2!3d31.2988874!4d-110.9549794!16s%2Fg%2F11zf0m97xm';

export default function StoreLocator() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>(
    'loading',
  );
  // Sin llave: usar siempre el mapa embed sin API, que ya funciona.
  // La llave anterior en Vercel estaba rota/restringida y mostraba
  // "Esta página no cargó bien Google Maps" en vez del mapa.
  const apiKey: string | undefined = undefined;

  useEffect(() => {
    if (!apiKey) {
      setStatus('unavailable');
      return;
    }
    let cancelled = false;
    const host = hostRef.current;
    if (!host) return;
    (async () => {
      try {
        await import('@googlemaps/extended-component-library/store_locator.js');
        if (cancelled) return;
        await customElements.whenDefined('gmpx-store-locator');
        if (cancelled || !host.isConnected) return;
        const loader = document.createElement('gmpx-api-loader');
        loader.setAttribute('key', apiKey);
        loader.setAttribute(
          'solution-channel',
          'GMP_QB_locatorplus_v11_cABD',
        );
        const locator = document.createElement(
          'gmpx-store-locator',
        ) as LocatorElement;
        locator.setAttribute('map-id', 'DEMO_MAP_ID');
        host.replaceChildren(loader, locator);
        locator.configureFromQuickBuilder({
          ...LOCATOR_CONFIGURATION,
          mapsApiKey: apiKey,
        });
        if (!cancelled) setStatus('ready');
      } catch {
        if (!cancelled) setStatus('unavailable');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [apiKey]);

  // Sin clave (o si el localizador no carga): mapa estándar sin clave.
  if (status === 'unavailable') {
    return (
      <div className="w-full h-full flex flex-col bg-[#121212]">
        <div className="bg-[#18181b] px-4 py-3 flex items-center justify-between border-b border-white/5">
          <div className="font-bold text-[13px] text-white">
            Taller de Carrocería y Pintura
          </div>
          <a
            className="bg-amber-500 text-black font-bold text-[11px] px-3 py-1.5 rounded-md no-underline inline-flex items-center gap-1"
            href={FALLBACK_MAP_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            Abrir en Maps ↗
          </a>
        </div>
        <iframe
          className="flex-1 w-full border-0"
          src="https://maps.google.com/maps?q=31.2988874,-110.9549794&z=16&output=embed"
          loading="lazy"
          allowFullScreen
          title="Mapa del taller"
        />
      </div>
    );
  }

  return (
    <div className="store-locator-host w-full h-full relative">
      <style>{GMX_STYLES}</style>
      {status === 'loading' && (
        <div className="absolute inset-0 flex items-center justify-center text-neutral-400 text-xs">
          Cargando mapa…
        </div>
      )}
      <div ref={hostRef} className="w-full h-full" />
    </div>
  );
}
