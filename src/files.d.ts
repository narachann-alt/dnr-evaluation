declare module '*.ttf' { const url: string; export default url; }
declare module 'pdfmake/build/pdfmake' { const p: { createPdf(doc: object, layouts?: object, fonts?: object): { getBlob(cb: (b: Blob) => void): void } }; export default p; }
