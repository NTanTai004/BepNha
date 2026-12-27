// Copy pinned, freely distributed OCR assets from installed npm packages.
// Generated files are ignored by Git; Vite includes them in public/dist for same-origin OCR.
import {mkdir,copyFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const files={
 'node_modules/tesseract.js/dist/worker.min.js':'public/ocr/worker.min.js',
 'node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js':'public/ocr/core/tesseract-core-lstm.wasm.js',
 'node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js':'public/ocr/core/tesseract-core-simd-lstm.wasm.js',
 'node_modules/@tesseract.js-data/vie/4.0.0_best_int/vie.traineddata.gz':'public/ocr/lang/vie.traineddata.gz',
 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz':'public/ocr/lang/eng.traineddata.gz',
 'node_modules/tesseract.js-core/LICENSE':'public/ocr/core/LICENSE.txt',
 'node_modules/tesseract.js/dist/worker.min.js.LICENSE.txt':'public/ocr/worker.LICENSE.txt'
};
for(const [source,destination] of Object.entries(files)){
 await mkdir(resolve(destination,'..'),{recursive:true});
 await copyFile(source,destination);
}
console.log('Prepared same-origin OCR worker and Vietnamese/English LSTM data.');
