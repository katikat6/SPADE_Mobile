import React, { useState } from 'react';
import { Alert, Share } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { COLORS } from './theme';
import { ENDPOINTS } from './api';

import SplashScreen from './screens/SplashScreen';
import LoginScreen from './screens/LoginScreen';
import SignupScreen from './screens/SignupScreen';
import MainMenuScreen from './screens/MainMenuScreen';
import HistoryScreen from './screens/HistoryScreen';
import ResultScreen from './screens/ResultScreen';
import SettingsScreen from './screens/SettingsScreen';

const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

// CSV Export Utility
const exportToCSV = async (recordsToExport, filename = 'SPADE_Test_Report.csv') => {
  try {
    const header =
      'Record ID,Fertilizer Name,Type,Source,Date,Nitrogen (ppm),Phosphorus (ppm),Potassium (ppm),pH Level,Sync Status\n';
    const rows = recordsToExport
      .map(
        (r) =>
          `${r.id},"${r.name}","${r.type || 'Organic'}","${r.source || 'CDO'}","${
            r.date
          }",${r.n},${r.p},${r.k},${r.ph},${r.sync_status || 'Synced'}`
      )
      .join('\n');

    await Share.share({
      title: filename,
      message: header + rows,
    });
  } catch (error) {
    Alert.alert('Export Error', 'Could not export CSV file.');
  }
};

function MainTabs({
  user,
  records,
  isSynced,
  onDeleteRecord,
  onClearAll,
  lastSynced,
  onManualSync,
  onSelectRecord,
}) {
  return (
    <Tab.Navigator
      screenOptions={{
        headerShown: false,
        tabBarStyle: {
          backgroundColor: COLORS.darkBrown,
          height: 60,
          paddingBottom: 8,
        },
        tabBarActiveTintColor: '#FFFFFF',
        tabBarInactiveTintColor: '#A89488',
      }}
    >
      <Tab.Screen
        name="Home"
        options={{
          tabBarIcon: ({ color }) => (
            <Ionicons name="home-outline" size={20} color={color} />
          ),
        }}
      >
        {(props) => (
          <MainMenuScreen
            {...props}
            user={user}
            records={records}
            isSynced={isSynced}
            lastSynced={lastSynced}
            onManualSync={() => onManualSync(false)}
            onSelectRecord={onSelectRecord}
          />
        )}
      </Tab.Screen>

      <Tab.Screen
        name="History"
        options={{
          tabBarIcon: ({ color }) => (
            <Ionicons name="time-outline" size={20} color={color} />
          ),
        }}
      >
        {(props) => (
          <HistoryScreen
            {...props}
            records={records}
            onDeleteRecord={onDeleteRecord}
            onExportCSV={exportToCSV}
            onSelectRecord={onSelectRecord}
          />
        )}
      </Tab.Screen>

      <Tab.Screen
        name="Settings"
        options={{
          tabBarIcon: ({ color }) => (
            <Ionicons name="settings-outline" size={20} color={color} />
          ),
        }}
      >
        {(props) => (
          <SettingsScreen
            {...props}
            user={user}
            recordsCount={records.length}
            onClearAll={onClearAll}
            lastSynced={lastSynced}
            onManualSync={() => onManualSync(false)}
          />
        )}
      </Tab.Screen>
    </Tab.Navigator>
  );
}

export default function App() {
  const [user, setUser] = useState({
    username: 'juswa',
    role: 'Farmer / Technician',
  });
  const [accessToken, setAccessToken] = useState(null);
  const [refreshToken, setRefreshToken] = useState(null);
  const [records, setRecords] = useState([]);
  const [isSynced, setIsSynced] = useState(false);
  const [lastSynced, setLastSynced] = useState('Not synced yet');
  const [selectedRecord, setSelectedRecord] = useState(null);

  const refreshAccessToken = async () => {
    if (!refreshToken) return null;
    try {
      const res = await fetch(ENDPOINTS.refresh, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh: refreshToken }),
      });
      if (!res.ok) return null;
      const data = await res.json();
      setAccessToken(data.access);
      return data.access;
    } catch {
      return null;
    }
  };

  // Fetches test records + fertilizer details and merges them together
  const handleManualSync = async (silent = false, tokenOverride = null) => {
    let token = tokenOverride || accessToken;
    if (!token) {
      if (!silent) {
        Alert.alert('Login Required', 'Please log in first to sync records.');
      }
      return;
    }

    try {
      const fetchBoth = async (activeToken) => {
        const headers = { Authorization: `Bearer ${activeToken}` };
        return Promise.all([
          fetch(ENDPOINTS.testRecords, { headers }),
          fetch(ENDPOINTS.fertilizers, { headers }),
        ]);
      };

      let [recRes, fertRes] = await fetchBoth(token);

      // If the login token expired, try renewing it once
      if (recRes.status === 401 || fertRes.status === 401) {
        const newToken = await refreshAccessToken();
        if (newToken) {
          token = newToken;
          [recRes, fertRes] = await fetchBoth(token);
        } else {
          if (!silent) {
            Alert.alert('Session Expired', 'Please log out and log back in.');
          }
          return;
        }
      }

      if (!recRes.ok || !fertRes.ok) {
        throw new Error(`Server error (${recRes.status} / ${fertRes.status})`);
      }

      const recJson = await recRes.json();
      const fertJson = await fertRes.json();

      // Supports both plain lists and paginated responses
      const rawRecords = Array.isArray(recJson) ? recJson : recJson.results || [];
      const rawFerts = Array.isArray(fertJson) ? fertJson : fertJson.results || [];

      // Lookup table to match each fertilizer ID to its real name, type, and source
      const fertMap = {};
      rawFerts.forEach((f) => {
        fertMap[f.fertilizer_id] = f;
      });

      const formattedRecords = rawRecords.map((record) => {
        const fert = fertMap[record.fertilizer] || {};
        return {
          id: record.record_id,
          name: fert.name || 'Organic Fertilizer',
          type: fert.type || 'Organic Input',
          source: fert.manufacturer_or_source || 'Cagayan de Oro',
          date: record.timestamp
            ? new Date(record.timestamp).toLocaleString('en-US', {
                month: 'short',
                day: 'numeric',
                year: 'numeric',
                hour: 'numeric',
                minute: '2-digit',
              })
            : 'Recent',
          ph: record.ph_level,
          n: record.nitrogen_value,
          p: record.phosphorus_value,
          k: record.potassium_value,
          sync_status: record.sync_status ? 'Synced (PostgreSQL)' : 'Pending',
        };
      });

      setRecords(formattedRecords);
      setIsSynced(true);
      setLastSynced('Just now');

      if (!silent) {
        Alert.alert(
          'Device Synced',
          `Loaded ${formattedRecords.length} record(s) from the SPADE server.`
        );
      }
    } catch (error) {
      console.error('Sync error:', error);
      setIsSynced(false);
      if (!silent) {
        Alert.alert(
          'Sync Failed',
          'Could not fetch records. Check your internet connection and try again.'
        );
      }
    }
  };

  // Called right after LoginScreen succeeds
  const handleLoginSuccess = (authData) => {
    setUser({
      id: authData.user_id,
      username: authData.username || 'Farmer',
      role: authData.role || 'Farmer / Technician',
    });

    if (authData.access) {
      setAccessToken(authData.access);
      setRefreshToken(authData.refresh || null);
      handleManualSync(true, authData.access);
    }
  };

  const handleDeleteRecord = async (id) => {
    if (!accessToken) {
      setRecords((prev) => prev.filter((item) => item.id !== id));
      return;
    }

    try {
      const response = await fetch(`${ENDPOINTS.testRecords}${id}/`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (response.ok) {
        setRecords((prev) => prev.filter((item) => item.id !== id));
      } else {
        Alert.alert('Delete Failed', 'Could not delete this record from the server.');
      }
    } catch (error) {
      console.error('Delete error:', error);
      Alert.alert('Connection Error', 'Could not reach the server to delete.');
    }
  };

  const handleClearAll = () => {
    setRecords([]);
    setIsSynced(false);
  };

  return (
    <SafeAreaProvider>
      <NavigationContainer>
        <Stack.Navigator
          screenOptions={{
            headerShown: false,
            animation: 'fade_from_bottom',
          }}
        >
          <Stack.Screen name="Splash" component={SplashScreen} />
          <Stack.Screen name="Login">
            {(props) => <LoginScreen {...props} onLogin={handleLoginSuccess} />}
          </Stack.Screen>
          <Stack.Screen name="SignUp">
            {(props) => <SignupScreen {...props} onLogin={handleLoginSuccess} />}
          </Stack.Screen>
          <Stack.Screen name="MainTabs">
            {(props) => (
              <MainTabs
                {...props}
                user={user}
                records={records}
                isSynced={isSynced}
                onDeleteRecord={handleDeleteRecord}
                onClearAll={handleClearAll}
                lastSynced={lastSynced}
                onManualSync={handleManualSync}
                onSelectRecord={setSelectedRecord}
              />
            )}
          </Stack.Screen>
        </Stack.Navigator>

        <ResultScreen
          record={selectedRecord}
          visible={!!selectedRecord}
          onClose={() => setSelectedRecord(null)}
          onExportCSV={exportToCSV}
        />
      </NavigationContainer>
    </SafeAreaProvider>
  );
}