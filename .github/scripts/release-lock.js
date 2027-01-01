'use strict';

// Usage: node release-lock.js acquire|release
//
// The release lock holds the id of the run that took it. A second run fails to
// take it, and only the run that holds it deletes it. Reads REDIS_URL, REDIS_TOKEN, OWNER and TTL.
class ReleaseLock {
  static KEY = 'folium:release-lock';

  constructor(url, token, fetch) {
    this.url = url;
    this.token = token;
    this.fetch = fetch;
  }

  async command(...parts) {
    const res = await this.fetch(`${this.url}/${parts.join('/')}`, {
      headers: { Authorization: `Bearer ${this.token}` },
    });
    if (!res.ok) throw new Error(`Redis ${parts[0]} failed: ${res.status}`);
    return (await res.json()).result;
  }

  async acquire(owner, ttl) {
    if ((await this.command('set', ReleaseLock.KEY, owner, 'nx', 'ex', ttl)) === 'OK') return;
    const holder = await this.command('get', ReleaseLock.KEY);
    // A run that is started again keeps its id, and its first try can still hold the lock.
    if (holder !== owner) throw new Error(`The release lock is held by run ${holder}. Wait for that run to end.`);
    await this.command('set', ReleaseLock.KEY, owner, 'ex', ttl);
  }

  async release(owner) {
    if ((await this.command('get', ReleaseLock.KEY)) !== owner) return false;
    await this.command('del', ReleaseLock.KEY);
    return true;
  }

  static async run([operation], env) {
    const lock = new ReleaseLock(env.REDIS_URL, env.REDIS_TOKEN, fetch);
    if (operation === 'acquire') {
      await lock.acquire(env.OWNER, env.TTL);
      console.log(`::notice::Release lock acquired (TTL: ${env.TTL}s)`);
    } else if (operation === 'release') {
      const released = await lock.release(env.OWNER);
      console.log(released ? '::notice::Release lock released' : '::notice::This run does not hold the release lock');
    } else {
      throw new Error(`Unknown operation: ${operation}`);
    }
  }
}

module.exports = { ReleaseLock };

if (require.main === module) {
  ReleaseLock.run(process.argv.slice(2), process.env).catch((e) => {
    console.error(`::error::${e.message}`);
    process.exit(1);
  });
}
