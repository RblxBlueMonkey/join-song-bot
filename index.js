require('dotenv').config();
const path = require('path');
const {
  Client,
  GatewayIntentBits,
  Events,
} = require('discord.js');

const {
  joinVoiceChannel,
  createAudioPlayer,
  createAudioResource,
  NoSubscriberBehavior,
  AudioPlayerStatus,
  entersState,
  VoiceConnectionStatus,
} = require('@discordjs/voice');

const config = require('./config');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildVoiceStates, // REQUIRED for voice connections
  ],
});

const channelCooldowns = new Map(); // channelId -> lastPlayedMs

function shouldTrigger(channelId, seconds = 10) {
  const now = Date.now();
  const last = channelCooldowns.get(channelId) || 0;
  if (now - last < seconds * 1000) return false;
  channelCooldowns.set(channelId, now);
  return true;
}

client.once(Events.ClientReady, (c) => {
  console.log(`✅ Logged in as ${c.user.tag}`);
});

client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
  try {
    // Only react to real users joining (not bot moves, not leaves)
    if (newState.member?.user?.bot) return;

    const justJoined = !oldState.channelId && newState.channelId;
    if (!justJoined) return;

    const channel = newState.channel;
    if (!channel) return;

    // Respect permissions
    if (!channel.joinable || !channel.speakable) return;

    // Avoid spamming short reconnects/moves
    if (!shouldTrigger(channel.id, config.cooldownSeconds ?? 10)) return;

    // Choose the audio file (per-channel override or default)
    const file =
      (config.channels && config.channels[channel.id]) || config.defaultSong;
    if (!file) return;

    const connection = joinVoiceChannel({
      channelId: channel.id,
      guildId: channel.guild.id,
      adapterCreator: channel.guild.voiceAdapterCreator,
      selfDeaf: true,
    });

    // Wait for the connection to be ready
    await entersState(connection, VoiceConnectionStatus.Ready, 15_000);

    const player = createAudioPlayer({
      behaviors: { noSubscriber: NoSubscriberBehavior.Play },
    });

    const resource = createAudioResource(path.resolve(file));
    const subscription = connection.subscribe(player);

    player.play(resource);

    // Disconnect once the sound finishes
    player.once(AudioPlayerStatus.Idle, () => {
      subscription?.unsubscribe();
      connection.destroy();
    });

    // Fail safe
    player.on('error', (err) => {
      console.error('Audio player error:', err);
      connection.destroy();
    });
  } catch (err) {
    console.error('Join handler error:', err);
  }
});

client.login(process.env.DISCORD_TOKEN);
