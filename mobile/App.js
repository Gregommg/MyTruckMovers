import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { api, setToken } from './src/api';
import { Icon, C } from './src/ui';
import WelcomeScreen from './src/WelcomeScreen';
import AuthScreen from './src/AuthScreen';
import HomeScreen from './src/HomeScreen';
import UserScreen from './src/UserScreen';
import DriverScreen from './src/DriverScreen';
import HistoryScreen from './src/HistoryScreen';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowAlert: true, shouldPlaySound: true, shouldSetBadge: false }),
});

export default function App() {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState(null); // { token, user, driver }
  const [pushEnabled, setPushEnabled] = useState(false);
  const [cfg, setCfg] = useState(null);
  const [screen, setScreen] = useState({ name: 'welcome' }); // welcome | auth
  const [tab, setTab] = useState('home');                     // home | map | history
  const [summary, setSummary] = useState({});                 // current request/job + route ETA, from the map screens
  const [avail, setAvail] = useState('offline');

  const start = async (token) => {
    setToken(token);
    const me = await api('/me');
    await AsyncStorage.setItem('tm_token', token);
    const savedPushToken = await AsyncStorage.getItem('tm_expo_push_token');
    if (savedPushToken) {
      try {
        await api('/push-subscriptions', { method: 'POST', body: { platform: 'expo', subscription: { token: savedPushToken } } });
        setPushEnabled(true);
      } catch (error) {
        console.error('Could not restore Expo push subscription:', error.message);
      }
    }
    if (me.driver) setAvail(me.driver.availability === 'busy' ? 'empty' : me.driver.availability);
    setTab('home');
    setSession({ token, user: me.user, driver: me.driver });
  };

  useEffect(() => {
    (async () => {
      try {
        setCfg(await api('/config'));
        const t = await AsyncStorage.getItem('tm_token');
        if (t) await start(t);
      } catch { await AsyncStorage.removeItem('tm_token'); }
      setReady(true);
    })();
  }, []);

  const logout = async () => {
    const pushToken = await AsyncStorage.getItem('tm_expo_push_token');
    if (pushToken) {
      try {
        await api('/push-subscriptions', { method: 'DELETE', body: { platform: 'expo', subscription: { token: pushToken } } });
      } catch (error) {
        console.error('Could not remove Expo push subscription:', error.message);
        Alert.alert('Notifications', 'Could not remove this device from push notifications. You can disable them in device settings.');
      }
    }
    await AsyncStorage.removeItem('tm_token');
    await AsyncStorage.removeItem('tm_expo_push_token');
    setPushEnabled(false);
    setToken(null); setSession(null); setSummary({}); setScreen({ name: 'welcome' });
  };

  const enablePush = async () => {
    try {
      if (!Device.isDevice) throw new Error('Push notifications require a physical device.');
      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('default', {
          name: 'Default',
          importance: Notifications.AndroidImportance.MAX,
        });
      }
      let permissions = await Notifications.getPermissionsAsync();
      if (permissions.status !== 'granted') permissions = await Notifications.requestPermissionsAsync();
      if (permissions.status !== 'granted') throw new Error('Allow notifications in your device settings to receive trip alerts.');
      const projectId = Constants.easConfig?.projectId || Constants.expoConfig?.extra?.eas?.projectId;
      if (!projectId) throw new Error('Set up the Expo EAS project ID before enabling push notifications.');
      const result = await Notifications.getExpoPushTokenAsync({ projectId });
      await api('/push-subscriptions', { method: 'POST', body: { platform: 'expo', subscription: { token: result.data } } });
      await AsyncStorage.setItem('tm_expo_push_token', result.data);
      setPushEnabled(true);
      Alert.alert('Notifications enabled', 'You will receive trip alerts on this device.');
    } catch (error) {
      Alert.alert('Could not enable notifications', error.message);
    }
  };

  const changeAvail = async (v, local) => {
    if (local) return setAvail(v); // server already updated it (job finished / cancelled)
    try { await api('/driver/availability', { method: 'POST', body: { availability: v } }); setAvail(v); }
    catch (e) { Alert.alert('Cannot change status', e.message); }
  };

  if (!ready) return <View style={{ flex: 1, justifyContent: 'center' }}><ActivityIndicator size="large" color={C.brand} /></View>;

  if (!session) {
    return (
      <View style={{ flex: 1 }}>
        <StatusBar style={screen.name === 'welcome' ? 'light' : 'dark'} />
        {screen.name === 'welcome'
          ? <WelcomeScreen onGo={(mode, role) => setScreen({ name: 'auth', mode, role })} />
          : <AuthScreen onAuth={start} cfg={cfg} retryCfg={async () => setCfg(await api('/config'))}
              initialMode={screen.mode} initialRole={screen.role} onBack={() => setScreen({ name: 'welcome' })} />}
      </View>
    );
  }

  const isDriver = session.user.role === 'driver';
  // screens stay mounted (so live tracking and sockets keep running) and are just hidden
  const pane = (name) => [{ flex: 1 }, tab !== name && { display: 'none' }];
  const tabs = [['home', 'home', 'Home'], ['map', isDriver ? 'navigation-variant' : 'map-marker-path', isDriver ? 'Jobs' : 'Request'], ['history', 'history', isDriver ? 'History' : 'Trips']];

  return (
    <View style={{ flex: 1 }}>
      <StatusBar style="dark" />
      <View style={pane('home')}>
        <HomeScreen session={session} focus={tab === 'home'} summary={summary} avail={avail} onAvail={changeAvail} goTab={setTab}
          onLogout={logout} onEnablePush={enablePush} pushEnabled={pushEnabled} />
      </View>
      <View style={pane('map')}>
        {isDriver
          ? <DriverScreen session={session} cfg={cfg} visible={tab === 'map'} avail={avail} onAvail={changeAvail} onSummary={setSummary} />
          : <UserScreen session={session} cfg={cfg} visible={tab === 'map'} onSummary={setSummary} />}
      </View>
      <View style={pane('history')}>
        <HistoryScreen role={session.user.role} cfg={cfg} focus={tab === 'history'} />
      </View>

      <View style={t.bar}>
        {tabs.map(([key, icon, label]) => (
          <TouchableOpacity key={key} style={t.item} onPress={() => setTab(key)}>
            <Icon name={icon} size={24} color={tab === key ? C.brand : C.muted} />
            <Text style={[t.label, tab === key && { color: C.brand }]}>{label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

const t = StyleSheet.create({
  bar: { flexDirection: 'row', backgroundColor: '#fff', borderTopWidth: 1, borderTopColor: C.line, paddingBottom: 18, paddingTop: 8 },
  item: { flex: 1, alignItems: 'center' },
  label: { fontSize: 11, fontWeight: '700', color: C.muted, marginTop: 2 },
});
