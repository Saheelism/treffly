// MapLibre and its styles, loaded on demand so the panel can show before the (large) map library arrives.
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import * as maplibregl from 'maplibre-gl';

maplibregl.setWorkerUrl(workerUrl);
export { maplibregl };
