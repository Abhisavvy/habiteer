import { describe, it, expect } from "vitest";
import { holderKey, matchKeys, payeeKey, preferPayee } from "../payeeKey";

describe("payeeKey", () => {
  it("keeps the hidden length of an email-masked UPI ID", () => {
    expect(payeeKey("******7731@ybl", "email")).toBe("mask:6:7731@ybl");
    expect(payeeKey("********************5501@unitype", "email")).toBe("mask:20:5501@unitype");
  });

  it("marks the length unknown for an SMS-masked UPI ID", () => {
    expect(payeeKey("*LINE@ybl", "sms")).toBe("mask:?:line@ybl");
    expect(payeeKey("*payu@hdfcban", "sms")).toBe("mask:?:payu@hdfcban");
  });

  it("keys a full UPI ID as itself, lower-cased", () => {
    expect(payeeKey("ZEPTOONLINE@ybl", "sms")).toBe("vpa:zeptoonline@ybl");
    expect(payeeKey("zepto.easebuzz@axisbank", "sms")).toBe("vpa:zepto.easebuzz@axisbank");
  });

  it("keys a name by its lower-cased words", () => {
    expect(payeeKey("Mr R  VENKATESH", "sms")).toBe("name:mr r venkatesh");
    expect(payeeKey("Zepto", "sms")).toBe("name:zepto");
  });

  it("returns an empty key for an empty payee", () => {
    expect(payeeKey("", "sms")).toBe("");
  });
});

describe("preferPayee — merging the SMS and email of one payment", () => {
  it("prefers a masked ID that knows its length", () => {
    expect(preferPayee("*LINE@ybl", "*******LINE@ybl")).toBe("*******LINE@ybl");
    expect(preferPayee("*******LINE@ybl", "*LINE@ybl")).toBe("*******LINE@ybl");
  });

  it("keeps the existing payee when the new one adds nothing", () => {
    expect(preferPayee("SAMPLE STALL", "")).toBe("SAMPLE STALL");
    expect(preferPayee("SAMPLE STALL", "SAMPLE STALL")).toBe("SAMPLE STALL");
  });

  it("fills an empty payee", () => {
    expect(preferPayee("", "Zepto")).toBe("Zepto");
  });
});

describe("payeeKey and preferPayee — savings-account email payees", () => {
  it("keys 'UPI ID (Name)' by the UPI ID alone, lower-cased", () => {
    expect(payeeKey("paytmqr1example@ptys (Sample Sweets)", "email")).toBe("vpa:paytmqr1example@ptys");
    expect(payeeKey("BHARATPE9000000001@yesbankltd (EXAMPLE PHARMA)", "email")).toBe("vpa:bharatpe9000000001@yesbankltd");
    expect(payeeKey("m1example@ybl (Example Biryani (Indiranagar))", "email")).toBe("vpa:m1example@ybl");
  });

  it("lets the email's full UPI ID replace the SMS's name, in either arrival order", () => {
    const sms = "Sample Sweets";
    const email = "paytmqr1example@ptys (Sample Sweets)";
    expect(preferPayee(sms, email)).toBe(email);
    expect(preferPayee(email, sms)).toBe(email);
  });

  it("ranks a full UPI ID above any masked one", () => {
    expect(preferPayee("******7731@ybl", "abcd7731@ybl")).toBe("abcd7731@ybl");
    expect(preferPayee("abcd7731@ybl (Shop)", "******7731@ybl")).toBe("abcd7731@ybl (Shop)");
  });

  it("still ranks a masked UPI ID above a plain name", () => {
    expect(preferPayee("ZEPTO", "*LINE@ybl")).toBe("*LINE@ybl");
    expect(preferPayee("*LINE@ybl", "ZEPTO")).toBe("*LINE@ybl");
  });
});

describe("masked UPI ID with the holder's name (savings emails from Dec 2026)", () => {
  it("keys by the mask and the visible tail, like any masked ID, not as a name", () => {
    expect(payeeKey("******7731@ybl (SAMPLE SHOP)", "email")).toBe("mask:6:7731@ybl");
    expect(payeeKey("******ab12@pthdfc (Mr SAMPLE NAME B)", "email")).toBe("mask:6:ab12@pthdfc");
  });

  it("replaces the SMS's plain name when the email for the same payment arrives, in either order", () => {
    const email = "******7731@ybl (SAMPLE SHOP)";
    expect(preferPayee("SAMPLE SHOP", email)).toBe(email);
    expect(preferPayee(email, "SAMPLE SHOP")).toBe(email);
  });

  it("beats the same mask without a name, and loses to a full UPI ID", () => {
    expect(preferPayee("******7731@ybl", "******7731@ybl (SAMPLE SHOP)")).toBe("******7731@ybl (SAMPLE SHOP)");
    expect(preferPayee("******7731@ybl (SAMPLE SHOP)", "abcdef7731@ybl (SAMPLE SHOP)")).toBe("abcdef7731@ybl (SAMPLE SHOP)");
  });
});

describe("holderKey — the holder's name as a key", () => {
  it("lower-cases, drops an honorific and cuts to 25 characters, where HDFC's SMS cuts names", () => {
    expect(holderKey("Mr SAMPLE NAME B")).toBe("name:sample name b");
    expect(holderKey("NARENDRA SHARMA OLI GANESH SHARMA OLI")).toBe("name:narendra sharma oli ganes");
    expect(holderKey("NARENDRA SHARMA OLI GANES")).toBe("name:narendra sharma oli ganes");
  });

  it("refuses names too short to identify anyone", () => {
    expect(holderKey("Ram")).toBeNull();
    expect(holderKey("12345")).toBeNull();
  });
});

describe("matchKeys — every key that identifies a payee, most specific first", () => {
  it("full UPI ID with a name: exact ID, then its masked form, then the name", () => {
    expect(matchKeys("paytmqr1example@ptys (Sample Sweets)", "email")).toEqual([
      "vpa:paytmqr1example@ptys", "mask:11:mple@ptys", "name:sample sweets",
    ]);
  });

  it("the card alert's masked ID lines up with the same shop's full ID", () => {
    const card = matchKeys("***********mple@ptys", "email");
    const account = matchKeys("paytmqr1example@ptys (Sample Sweets)", "email");
    expect(card).toEqual(["mask:11:mple@ptys"]);
    expect(account).toContain(card[0]);
  });

  it("masked ID with a name: the mask, then the name", () => {
    expect(matchKeys("******7731@ybl (SAMPLE SHOP)", "email")).toEqual(["mask:6:7731@ybl", "name:sample shop"]);
  });

  it("an SMS name gives its exact key and its holder key, which match the email's name", () => {
    expect(matchKeys("Mr R  VENKATESH", "sms")).toEqual(["name:mr r venkatesh", "name:r venkatesh"]);
    expect(matchKeys("NARENDRA SHARMA OLI GANES", "sms")).toEqual(["name:narendra sharma oli ganes"]);
    expect(matchKeys("x@ybl (NARENDRA SHARMA OLI GANESH SHARMA OLI)", "email")).toContain("name:narendra sharma oli ganes");
  });

  it("adds nothing for SMS masks, account transfers or an empty payee", () => {
    expect(matchKeys("*LINE@ybl", "sms")).toEqual(["mask:?:line@ybl"]);
    expect(matchKeys("account *9876", "email")).toEqual(["name:account *9876"]);
    expect(matchKeys("", "email")).toEqual([]);
  });
});
