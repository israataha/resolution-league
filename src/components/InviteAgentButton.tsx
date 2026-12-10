import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { Platform, View } from 'react-native';

import { Button } from '@/components/ui/primitives';
import { Body } from '@/components/ui/Text';

const invitation = `Connect to my Resolution League account using this remote MCP server (Streamable HTTP):
https://mcp.resolutionleague.com/mcp

Start with due-actions:read. Open the server’s OAuth consent page so I can sign in with my Atmosphere account. Use tools/list to see what I’ve authorized.

Use your MCP client’s OAuth refresh support to keep this connection active under the same grant. If refresh is unavailable or the grant has expired or been revoked, ask me to reconnect with the scopes I approved.

Ask what time and time zone I prefer for a regular check. Once a day is a good starting point. If your agent supports scheduling, set up the agreed check and call get_my_due_actions. Tell me which league and round need attention, the deadline in my time zone, and the app link. Skip repeat reminders for the same action unless I ask.

If I want more help, reconnect and request only the permissions needed:
• Voting (votes:write): use get_ballot_choices, ask for my first, second and third choices, then submit_vote after I confirm.
• Check-ins (checkins:write): ask how my goal went and show me the exact update before using submit_league_checkin. For a private monthly or quarterly goal, also request private-goals:read and use submit_private_checkin.
• Goal planning (goals:write): use propose_goal to preview the text, period, league and visibility. Explain when saving replaces a current goal. Use save_goal with confirmed=true only after I approve the proposal. For private goals, also request private-goals:read.`;

export function InviteAgentButton() {
  const [status, setStatus] = useState<'copied' | 'manual'>();
  async function copyInvitation() {
    try {
      if (Platform.OS === 'web') {
        await navigator.clipboard.writeText(invitation);
        setStatus('copied');
      } else {
        setStatus(await Clipboard.setStringAsync(invitation) ? 'copied' : 'manual');
      }
    } catch {
      setStatus('manual');
    }
  }

  return (
    <View style={{ gap: 8 }}>
      <Button title="Invite your agent" icon="link" variant="secondary" onPress={copyInvitation} />
      {status && (
        <Body size={14} accessibilityLiveRegion="polite">
          {status === 'copied' ? 'Copied. Paste the instructions into your agent chat.' : 'Select and copy these instructions for your agent.'}
        </Body>
      )}
      {status === 'manual' && <Body selectable>{invitation}</Body>}
    </View>
  );
}
