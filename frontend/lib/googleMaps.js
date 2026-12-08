const loaderKey = Symbol.for("biomass.googleMapsLoader");
const callbackName = "biomassGoogleMapsReady";

export function loadGoogleMaps() {
  if (window[loaderKey]) return window[loaderKey];
  if (window.google?.maps?.importLibrary) return Promise.resolve(window.google.maps);

  const apiKey = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
  if (!apiKey) return Promise.reject(new Error("Google Maps is missing its API key."));

  const params = new URLSearchParams({ key: apiKey, loading: "async", callback: callbackName });
  const script = document.createElement("script");
  script.src = `https://maps.googleapis.com/maps/api/js?${params}`;
  script.async = true;

  window[loaderKey] = new Promise((resolve, reject) => {
    window[callbackName] = () => {
      delete window[callbackName];
      resolve(window.google.maps);
    };
    script.onerror = () => {
      delete window[callbackName];
      script.remove();
      reject(new Error("Google Maps could not load. Check the Maps API configuration."));
    };
  }).catch((error) => {
    delete window[loaderKey];
    throw error;
  });

  // Keep the script and its promise for the lifetime of the page.
  document.head.appendChild(script);
  return window[loaderKey];
}
