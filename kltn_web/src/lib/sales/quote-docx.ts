import type PizZip from "pizzip";

const marker = "@@DHP_QR_IMAGE@@";
const markerTag = /<w:t(?:\s[^>]*)?>@@DHP_QR_IMAGE@@<\/w:t>/;
const imageRelationship = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

export function hasValidQuoteQrPlacement(zip: PizZip, renderedText: string) {
  if (zip.file(/^word\/(header|footer)\d*\.xml$/).some((part) => part.asText().includes(marker))) return false;
  const count = renderedText.split(marker).length - 1;
  if (count === 0) return true;
  return count === 1
    && markerTag.test(zip.file("word/document.xml")?.asText() ?? "")
    && Boolean(zip.file("word/_rels/document.xml.rels")?.asText().includes("</Relationships>"))
    && Boolean(zip.file("[Content_Types].xml")?.asText().includes("</Types>"));
}

export function setQuoteQrImage(zip: PizZip, png?: Buffer) {
  const docPath = "word/document.xml";
  const relPath = "word/_rels/document.xml.rels";
  const xml = zip.file(docPath)?.asText();
  if (!xml?.includes(marker)) return false;
  const relationships = zip.file(relPath)?.asText();
  const types = zip.file("[Content_Types].xml")?.asText();
  if (!png || !relationships?.includes("</Relationships>") || !types?.includes("</Types>") || !markerTag.test(xml)) {
    zip.file(docPath, xml.replaceAll(marker, ""));
    return false;
  }

  const relIds = new Set([...relationships.matchAll(/\bId="([^"]+)"/g)].map((match) => match[1]));
  let id = 1;
  while (relIds.has(`rId${id}`)) id++;
  const relId = `rId${id}`;
  const drawingIds = [...xml.matchAll(/<wp:docPr\b[^>]*\bid="(\d+)"/g)].map((match) => Number(match[1]));
  const drawingId = Math.max(0, ...drawingIds) + 1;
  const size = 40 * 36000;
  const drawing = `<w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0">
    <wp:extent cx="${size}" cy="${size}"/><wp:docPr id="${drawingId}" name="Mã QR thanh toán"/>
    <a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
      <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">
        <pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture">
          <pic:nvPicPr><pic:cNvPr id="0" name="Mã QR thanh toán"/><pic:cNvPicPr/></pic:nvPicPr>
          <pic:blipFill><a:blip xmlns:r="${imageRelationship}" r:embed="${relId}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>
          <pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${size}" cy="${size}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr>
        </pic:pic>
      </a:graphicData>
    </a:graphic>
  </wp:inline></w:drawing>`;
  zip.file("word/media/quote-qr.png", png);
  zip.file(relPath, relationships.replace("</Relationships>",
    `<Relationship Id="${relId}" Type="${imageRelationship}/image" Target="media/quote-qr.png"/></Relationships>`));
  if (!/Extension="png"/i.test(types)) {
    zip.file("[Content_Types].xml", types.replace("</Types>", '<Default Extension="png" ContentType="image/png"/></Types>'));
  }
  zip.file(docPath, xml.replace(markerTag, drawing).replaceAll(marker, ""));
  return true;
}
