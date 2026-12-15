import "server-only";
import path from "node:path";
import { Document, Font, Page, Text, View, renderToBuffer, StyleSheet } from "@react-pdf/renderer";
import type { ExportDocument } from "./export-renderer";

Font.register({ family: "AiReportNoto", fonts: [
  { src: path.join(process.cwd(), "public/fonts/noto-sans/NotoSans-Regular.ttf"), fontWeight: 400 },
  { src: path.join(process.cwd(), "public/fonts/noto-sans/NotoSans-Bold.ttf"), fontWeight: 700 },
] });
Font.registerHyphenationCallback(word => [word]);
const styles = StyleSheet.create({
  page: { fontFamily: "AiReportNoto", fontSize: 10, padding: 36, paddingBottom: 48, lineHeight: 1.5, color: "black" },
  title: { fontSize: 18, fontWeight: 700, marginBottom: 18 },
  heading: { fontSize: 12, fontWeight: 700, marginTop: 12, marginBottom: 6 },
  paragraph: { marginBottom: 8 },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: "lightgray" },
  header: { flexDirection: "row", backgroundColor: "whitesmoke", fontWeight: 700 },
  cell: { flexGrow: 1, flexBasis: 0, padding: 6, fontSize: 9 },
});

export async function renderExportPdf(document: ExportDocument): Promise<Buffer> {
  const wide = document.blocks.some(block => block.kind === "table" && block.headers.length > 5);
  return renderToBuffer(<Document title={document.title} author="KLTN ERP" language="vi-VN">
    <Page size="A4" orientation={wide ? "landscape" : "portrait"} style={styles.page}>
      <Text style={styles.title}>{document.title}</Text>
      {document.blocks.map((block, index) => block.kind === "table" ? <View key={index}>
        <View style={styles.header} fixed>{block.headers.map((header, column) => <Text key={column} style={styles.cell}>{header}</Text>)}</View>
        {block.rows.map((row, rowIndex) => <View key={rowIndex} style={styles.row}>
          {row.map((value, column) => <Text key={column} style={styles.cell}>{String(value)}</Text>)}
        </View>)}
      </View> : <Text key={index} style={block.kind === "heading" ? styles.heading : styles.paragraph}>{block.text}</Text>)}
    </Page>
  </Document>);
}
