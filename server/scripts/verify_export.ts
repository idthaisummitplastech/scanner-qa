import ExcelJS from "exceljs";
import http from "http";

const token =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpZCI6MSwidXNlcm5hbWUiOiJhZG1pbiIsImVtYWlsIjoiYWRtaW5AcWdhdGUubG9jYWwiLCJuYW1lIjoiU3lzdGVtIEFkbWluaXN0cmF0b3IiLCJyb2xlIjoiYWRtaW4iLCJpYXQiOjE3ODk2MTk0ODcsImV4cCI6MTc4OTY2MjY4N30.yqS5f716edqNW6XnF1hS8to5fRrg4N5q7-5_rLswGBo";

async function testExport() {
  const options = {
    hostname: "localhost",
    port: 5001,
    path: "/api/logs/export",
    method: "GET",
    headers: {
      Authorization: `Bearer ${token}`,
    },
  };

  const req = http.request(options, (res) => {
    console.log("Export Status Code:", res.statusCode);
    console.log("Content-Disposition:", res.headers["content-disposition"]);
    const chunks: Buffer[] = [];
    res.on("data", (chunk) => chunks.push(chunk));
    res.on("end", async () => {
      const buffer = Buffer.concat(chunks);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(buffer as any);
      console.log("Workbook Sheet Count:", workbook.worksheets.length);
      workbook.worksheets.forEach((ws, i) => {
        console.log(
          `Sheet ${i + 1}: name='${ws.name}', rowCount=${ws.rowCount}`,
        );
      });
    });
  });
  req.end();
}

testExport();
