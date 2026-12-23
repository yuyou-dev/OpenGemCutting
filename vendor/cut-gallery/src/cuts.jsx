import { createRoot } from "react-dom/client";
import "@fontsource-variable/noto-sans-sc";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import { getLocale, initializeLocale, subscribeLocale } from "./i18n/locale.js";
import { CutGalleryPage } from "./components/CutGalleryPage.jsx";
import { RenderBoundary } from "./components/RenderBoundary.jsx";
import { TechnicalSupportProvider } from "./components/TechnicalSupport.jsx";
import { createPresetLibrary, createStaticPresetProvider } from "./domain/presetLibrary.js";
import "./components/cut-gallery.css";

initializeLocale({ browserLanguages: navigator.languages });
const updatePageLanguage = () => { document.documentElement.lang = getLocale(); };
subscribeLocale(updatePageLanguage);
updatePageLanguage();

const root = document.getElementById("root");
const dataBase = root.dataset.library ?? import.meta.env.BASE_URL;
const library = createPresetLibrary([createStaticPresetProvider({ publicBase: dataBase })]);
createRoot(root).render(<TechnicalSupportProvider><RenderBoundary><CutGalleryPage library={library} dataBase={dataBase} /></RenderBoundary></TechnicalSupportProvider>);
