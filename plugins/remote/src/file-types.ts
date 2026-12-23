export const editable = /\.(?:txt|md|csv|tsv|json|ya?ml|toml|conf|ini|properties)$/i
export const photos = /\.(?:png|jpe?g|gif|webp)$/i
export const office = /\.(?:docx|xlsx)$/i
export const previewable = (name: string) => editable.test(name) || photos.test(name) || office.test(name) || /\.log$/i.test(name)
export const supported = (name: string) => previewable(name) || /\.(?:pdf|zip|7z|tar|gz|doc|xls|pptx|bmp|tiff?)$/i.test(name)
