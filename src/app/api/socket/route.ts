
import { NextRequest, NextResponse } from "next/server";
import * as cheerio from "cheerio";

const BASE = "https://www.petrotrade.com.eg/billing/";

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/158.0.0.0 Safari/537.36";

const MY_FIELDS = {
  T8: "00",
  T7: "03",
  T6: "06",
  T5: "67",
  T4: "12",
  T3: "12",
  T2: "19",
  T1: "11",
};

// إدارة Cookies
function saveCookies(res: Response, cookies: Record<string, string>) {
  for (const c of res.headers.getSetCookie()) {
    const [pair] = c.split(";");
    const [k, ...v] = pair.split("=");

    if (k) {
      cookies[k.trim()] = v.join("=");
    }
  }
}

function cookieHeader(cookies: Record<string, string>) {
  return Object.entries(cookies)
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

export async function GET(req: NextRequest) {
  try {
    const cookies: Record<string, string> = {};

    // 1. GET صفحة الاستعلام
    let res = await fetch(new URL("billq.aspx", BASE), {
      headers: {
        "User-Agent": UA,
      },
      cache: "no-store",
    });

    saveCookies(res, cookies);

    const html = await res.text();
    const $ = cheerio.load(html);


    // 2. تجهيز POST
    const data = new URLSearchParams();

    $("input[type=hidden]").each((_, el) => {
      const name = $(el).attr("name");

      if (name) {
        data.set(name, $(el).attr("value") || "");
      }
    });

    for (const [k, v] of Object.entries(MY_FIELDS)) {
      data.set(k, v);
    }

    const btn = $("input[name=BCrn]");

    if (btn.length) {
      data.set("BCrn", btn.attr("value") || "");
    }

    // 3. POST
    res = await fetch(new URL("billq.aspx", BASE), {
      method: "POST",
      redirect: "manual",
      headers: {
        "User-Agent": UA,
        "Content-Type": "application/x-www-form-urlencoded",
        Cookie: cookieHeader(cookies),
      },
      body: data.toString(),
      cache: "no-store",
    });

    saveCookies(res, cookies);

    // 4. استخراج بيانات الفاتورة
    const resinvo = await fetch(new URL("invo.aspx", BASE), {
      headers: {
        "User-Agent": UA,
        Cookie: cookieHeader(cookies),
      },
      cache: "no-store",
    });

    const invoiceHtml = await resinvo.text();
    const $I = cheerio.load(invoiceHtml);

    const invoices: string[][] = [];

    $I(".table tr").each((_, tr) => {
      const cells = $I(tr)
        .find("td")
        .map((_, td) => $I(td).text().trim())
        .get();

      invoices.push(cells);
    });

    // 5. متابعة Redirect
    const loc = res.headers.get("location") || "Reading.aspx";

    console.log({loc})

    const redirectUrl = new URL(loc, new URL("billq.aspx", BASE));

    res = await fetch(redirectUrl, {
      headers: {
        "User-Agent": UA,
        Cookie: cookieHeader(cookies),
      },
      cache: "no-store",
    });

    const finalHtml = await res.text();
    const $F = cheerio.load(finalHtml);

    // 6. استخراج البيانات
    const result = {
      name: $F("#sName").text().trim(),
      subscriberNumber: $F("#sCrn").text().trim(),
      region: $F("#MAN").text().trim(),
      debt: $F("#Label1").text().trim(),
      previousReading: $F(
        "#ContentPlaceHolder1_sabks"
      ).attr("value") || null,

      invoices,
      redirect: redirectUrl.toString(),
    };

    return NextResponse.json(result);

  } catch (error) {
    console.error("SOCKET API ERROR:", error);

    return NextResponse.json(
      {
        error: "Failed to fetch subscriber data",
        details:
          error instanceof Error ? error.message : String(error),
      },
      { status: 500 }
    );
  }
}
