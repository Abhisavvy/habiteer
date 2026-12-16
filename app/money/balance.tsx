import { useState } from "react";
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, View } from "react-native";
import { router } from "expo-router";
import { HardShadow } from "@/components/HardShadow";
import { BackButton } from "@/components/BackButton";
import { theme } from "@/constants/theme";
import { formatRupees } from "@/features/money/ui/derived";
import { formatMonth, parseRupeesInput } from "@/features/money/ui/describe";
import { asOfLabel, correction } from "@/features/money/ui/balance";
import { useBankBalance } from "@/features/money/ui/useBalance";
import { useCategoriesQuery, useSaveKnownBalance } from "@/features/money/ui/useMoney";
import { PaymentRow } from "@/features/money/ui/components/PaymentRow";
import { m } from "@/features/money/ui/components/styles";
import { PaperBackground } from "@/components/PaperBackground";

const SOURCE = { statement: "Bank statement", you: "You, from your bank app", sms: "Bank SMS" } as const;
const SHOWN = 40;

/**
 * Bank balance (PLAN-balance.md): the latest known balance plus every payment
 * on the account since. "My bank shows" saves what the bank app says now; the
 * difference from what Habiteer worked out is money it never saw.
 */
export default function BalanceScreen() {
  const bank = useBankBalance({ history: 6 });
  const catsQ = useCategoriesQuery();
  const save = useSaveKnownBalance();
  const [typed, setTyped] = useState("");
  const [saved, setSaved] = useState<{ expected: number; actual: number } | null>(null);
  const b = bank.balance;
  const paise = parseRupeesInput(typed);

  const onSave = () => {
    if (!b || paise === null) return;
    const expected = b.balancePaise;
    save.mutate(
      { last4: b.known.last4, balancePaise: paise, expectedPaise: expected },
      {
        onSuccess: () => {
          setSaved({ expected, actual: paise });
          setTyped("");
        },
        onError: (e: Error) => Alert.alert("Couldn't save that balance", e.message),
      },
    );
  };

  return (
    <View style={m.root}>
      <PaperBackground id="balance-bg" />
      <ScrollView contentContainerStyle={m.scroll} keyboardShouldPersistTaps="handled">
        <View style={m.headerRow}>
          <BackButton fallback="/money" />
          <Text style={m.title}>Bank balance</Text>
        </View>

        {bank.isLoading ? <ActivityIndicator style={{ marginTop: 20 }} /> : null}
        {bank.error ? <Text style={m.error}>Couldn't load the balance. Go back and try again.</Text> : null}
        {!bank.isLoading && !bank.error && !b ? (
          <Text style={m.muted}>No known balance yet. The statement check saves one, or type what your bank app shows below.</Text>
        ) : null}

        {b ? (
          <>
            <HardShadow style={m.card}>
              <Text style={m.label}>IN YOUR BANK · ACCOUNT ENDING {b.known.last4}</Text>
              <Text style={m.big}>{formatRupees(b.balancePaise)}</Text>
              <Text style={m.muted}>
                {formatRupees(b.known.balancePaise)} at {asOfLabel(b.known, bank.todayIST)} ({SOURCE[b.known.source].toLowerCase()}), then
                +{formatRupees(b.inPaise)} in and −{formatRupees(b.outPaise)} out across {b.since.length} payment
                {b.since.length === 1 ? "" : "s"}.
              </Text>
              <Text style={m.muted}>Salary sends no email. It counts once its bank SMS arrives, or when the statement check brings it in.</Text>
            </HardShadow>

            <HardShadow style={m.card}>
              <Text style={m.label}>DOES YOUR BANK SHOW SOMETHING ELSE?</Text>
              <TextInput
                style={[m.input, { fontSize: 20, height: 50 }]}
                value={typed}
                onChangeText={(t) => {
                  setTyped(t);
                  setSaved(null);
                }}
                keyboardType="decimal-pad"
                placeholder={String(Math.round(b.balancePaise / 100))}
                placeholderTextColor="rgba(36,27,51,0.35)"
                aria-label="Balance your bank app shows"
              />
              {paise !== null ? (
                <Text style={m.muted}>
                  {paise === b.balancePaise
                    ? "Same as Habiteer. Saving it just marks the balance as checked now."
                    : `${formatRupees(Math.abs(paise - b.balancePaise))} ${paise < b.balancePaise ? "less" : "more"} than Habiteer worked out: a payment it never saw.`}
                </Text>
              ) : null}
              <HardShadow
                style={[m.primary, (paise === null || save.isPending) && { opacity: 0.45 }]}
                disabled={paise === null || save.isPending}
                onPress={onSave}
                haptic="medium"
              >
                <Text style={m.primaryText}>{save.isPending ? "Saving…" : "My bank shows this"}</Text>
              </HardShadow>
              {saved ? (
                <Text style={[m.muted, { color: theme.color.ink }]}>
                  Saved.{" "}
                  {saved.actual === saved.expected
                    ? "It matched to the rupee."
                    : `Habiteer was ${formatRupees(Math.abs(saved.actual - saved.expected))} ${saved.actual < saved.expected ? "high" : "low"}. Look in your bank app for that payment and add it, so your spending counts it.`}
                </Text>
              ) : null}
            </HardShadow>

            <HardShadow style={m.card}>
              <Text style={m.label}>SINCE {asOfLabel(b.known, bank.todayIST).toUpperCase()}</Text>
              {b.since.length === 0 ? <Text style={m.muted}>No payments on this account since then.</Text> : null}
              {b.since.slice(0, SHOWN).map((t) => (
                <PaymentRow key={t.id} t={t} categories={catsQ.data ?? []} todayStr={bank.todayIST} onPress={() => router.push(`/money/${t.id}`)} />
              ))}
              {b.since.length > SHOWN ? <Text style={m.muted}>And {b.since.length - SHOWN} earlier.</Text> : null}
            </HardShadow>

            {bank.monthEnds.length ? (
              <HardShadow style={m.card}>
                <Text style={m.label}>AT EACH MONTH'S END</Text>
                {[...bank.monthEnds].reverse().map((e) => (
                  <View key={e.month} style={m.row}>
                    <Text style={m.body}>{formatMonth(e.month)}</Text>
                    <View style={{ alignItems: "flex-end" }}>
                      <Text style={m.amount}>{formatRupees(e.endPaise)}</Text>
                      {e.changePaise !== null ? (
                        <Text style={[m.muted, e.changePaise > 0 && m.credit]}>
                          {e.changePaise >= 0 ? "+" : "−"}
                          {formatRupees(Math.abs(e.changePaise))} in the month
                        </Text>
                      ) : null}
                    </View>
                  </View>
                ))}
                <Text style={m.muted}>Worked out from the bank statement and every payment since. Months before the statement check are left out.</Text>
              </HardShadow>
            ) : null}

            {bank.history.length > 1 || bank.history.some((k) => k.expectedPaise !== null) ? (
              <HardShadow style={m.card}>
                <Text style={m.label}>KNOWN BALANCES</Text>
                {bank.history.slice(0, 5).map((k) => {
                  const diff = correction(k);
                  return (
                    <View key={`${k.asOf}-${k.source}`} style={m.row}>
                      <View style={{ flex: 1 }}>
                        <Text style={m.body}>{formatRupees(k.balancePaise)}</Text>
                        <Text style={m.muted}>
                          {asOfLabel(k, bank.todayIST)} · {SOURCE[k.source]}
                          {diff ? ` · Habiteer was ${formatRupees(Math.abs(diff))} ${diff < 0 ? "high" : "low"}` : diff === 0 ? " · matched" : ""}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </HardShadow>
            ) : null}
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}
