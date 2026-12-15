import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Platform,
  StyleSheet,
  View,
} from 'react-native';
import {
  EcrTerminal,
  type EcrSignOn,
  type EcrTerminalCapabilities,
} from 'react-native-amwal-ecr';
import {
  asksSignOn,
  secureHashKeyFor,
  terminalPlan,
  type AppSettings,
  type SavedTerminal,
} from './model';
import { TerminalEditScreen } from './screens/TerminalEditScreen';
import { TerminalsScreen } from './screens/TerminalsScreen';
import { TransactionScreen } from './screens/TransactionScreen';
import type { SignOnView } from './signOn';
import { loadTill, saveTill } from './storage';
import { colors } from './theme';

type Screen =
  | { name: 'pay' }
  | { name: 'terminals' }
  | { name: 'edit'; originalSerial: string | null };

export default function App() {
  const [ready, setReady] = useState(false);
  const [terminals, setTerminals] = useState<SavedTerminal[]>([]);
  const [settings, setSettings] = useState<AppSettings>({
    environment: 'SIT',
    wifiSecureHashKey: '',
    webServiceSecureHashKey: '',
  });
  const [screen, setScreen] = useState<Screen>({ name: 'pay' });
  const [selectedSerial, setSelectedSerial] = useState<string | null>(null);
  const [signOns, setSignOns] = useState<Record<string, SignOnView>>({});

  useEffect(() => {
    loadTill()
      .then((loaded) => {
        setTerminals(loaded.terminals);
        setSettings(loaded.settings);
        setSelectedSerial(loaded.terminals[0]?.serialNumber ?? null);
      })
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (!ready) return;
    saveTill({ terminals, settings }).catch(() => undefined);
  }, [ready, terminals, settings]);

  // A sign-on answered with the old keys or environment (often "key missing")
  // says nothing about the new ones. Forget them, so the next view asks again
  // instead of showing "not ready" until the terminal is picked once more.
  useEffect(() => {
    setSignOns({});
  }, [settings]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (screen.name === 'edit') {
          setScreen({ name: 'terminals' });
          return true;
        }
        if (screen.name === 'terminals') {
          setScreen({ name: 'pay' });
          return true;
        }
        return false;
      }
    );
    return () => subscription.remove();
  }, [screen]);

  const open = (terminal: SavedTerminal) => {
    const config = {
      port: terminal.port || 9100,
      merchantId: terminal.merchantId,
      terminalId: terminal.terminalId,
      environment: settings.environment,
      secureHashKey: secureHashKeyFor(terminal, settings),
    };
    if (terminal.transport === 'appToApp') {
      return EcrTerminal.appToApp({
        serialNumber: terminal.serialNumber,
        config,
      });
    }
    return new EcrTerminal({
      host: terminal.ipAddress,
      serialNumber: terminal.serialNumber,
      transport: terminal.transport,
      config,
    });
  };

  const applySignOn = (serial: string, answer: EcrSignOn) => {
    if (answer.outcome === 'available') {
      setSignOns((current) => ({
        ...current,
        [serial]: answer.capabilities.available
          ? { kind: 'ready', capabilities: answer.capabilities }
          : {
              kind: 'notReady',
              reason: answer.capabilities.reason || 'Not ready',
              capabilities: answer.capabilities,
            },
      }));
    } else if (answer.outcome === 'unavailable') {
      setSignOns((current) => ({
        ...current,
        [serial]: {
          kind: 'notReady',
          reason: answer.reason,
          capabilities: answer.capabilities,
        },
      }));
    } else {
      setSignOns((current) => ({
        ...current,
        [serial]: { kind: 'noAnswer', reason: answer.failure.message },
      }));
    }
  };

  const check = async (terminal: SavedTerminal) => {
    if (terminal.transport === 'appToApp') {
      setSignOns((current) => ({
        ...current,
        [terminal.serialNumber]: {
          kind: 'notReady',
          reason:
            'Sign-on is not used for app to app yet — start a transaction and the terminal answers with what it permits',
        },
      }));
      return;
    }
    const plan = terminalPlan(terminal, settings);
    if (!plan.ready) {
      setSignOns((current) => ({
        ...current,
        [terminal.serialNumber]: {
          kind: 'notReady',
          reason: plan.issues.join('\n') || 'This terminal is not configured',
        },
      }));
      return;
    }
    setSignOns((current) => ({
      ...current,
      [terminal.serialNumber]: { kind: 'asking' },
    }));
    try {
      applySignOn(terminal.serialNumber, await open(terminal).signOn());
    } catch (error) {
      setSignOns((current) => ({
        ...current,
        [terminal.serialNumber]: {
          kind: 'noAnswer',
          reason: error instanceof Error ? error.message : String(error),
        },
      }));
    }
  };

  if (!ready) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (screen.name === 'terminals') {
    return (
      <TerminalsScreen
        settings={settings}
        signOns={signOns}
        terminals={terminals}
        onAdd={() => setScreen({ name: 'edit', originalSerial: null })}
        onBack={() => setScreen({ name: 'pay' })}
        onCheck={(terminal) => {
          check(terminal).catch(() => undefined);
        }}
        onDelete={(serial) => {
          setTerminals((current) =>
            current.filter((terminal) => terminal.serialNumber !== serial)
          );
          if (selectedSerial === serial) setSelectedSerial(null);
        }}
        onEdit={(serial) => setScreen({ name: 'edit', originalSerial: serial })}
        onSettings={setSettings}
      />
    );
  }

  if (screen.name === 'edit') {
    return (
      <TerminalEditScreen
        original={
          terminals.find(
            (terminal) => terminal.serialNumber === screen.originalSerial
          ) ?? null
        }
        others={terminals.filter(
          (terminal) => terminal.serialNumber !== screen.originalSerial
        )}
        onDone={() => setScreen({ name: 'terminals' })}
        onSave={(terminal) => {
          setTerminals((current) => {
            const without = current.filter(
              (item) => item.serialNumber !== screen.originalSerial
            );
            return [...without, terminal];
          });
          setSelectedSerial(terminal.serialNumber);
          setScreen({ name: 'terminals' });
        }}
      />
    );
  }

  return (
    <TransactionScreen
      open={open}
      selectedSerial={selectedSerial}
      settings={settings}
      signOn={selectedSerial ? signOns[selectedSerial] : undefined}
      terminals={terminals}
      onOpenTerminals={() => setScreen({ name: 'terminals' })}
      onProfile={(serial, capabilities: EcrTerminalCapabilities) =>
        setSignOns((current) => ({
          ...current,
          [serial]: { kind: 'ready', capabilities },
        }))
      }
      onRefresh={(terminal) => check(terminal)}
      onSelect={(terminal) => {
        setSelectedSerial(terminal.serialNumber);
        if (asksSignOn(terminal)) check(terminal).catch(() => undefined);
      }}
    />
  );
}

const styles = StyleSheet.create({
  loading: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    flex: 1,
    justifyContent: 'center',
  },
});
