import * as React from 'react';
import { describe, expect, test } from 'bun:test';
import { createHookHarness, firstProps, hostProps } from './hookTestHarness';

describe('hookTestHarness renderTree instance keying', () => {
  test('sibling instances of the same stateful component keep isolated state and effect cleanups', () => {
    const cleanups: string[] = [];

    function Counter({ label }: { label: string }) {
      const [count, setCount] = React.useState(0);
      React.useEffect(() => {
        return () => {
          cleanups.push(label);
        };
      }, [label]);
      return (
        <button type="button" data-label={label} onClick={() => setCount(c => c + 1)}>
          {`${label}:${count}`}
        </button>
      );
    }

    function Pair({ showSecond }: { showSecond: boolean }) {
      return (
        <div>
          <Counter label="first" />
          {showSecond && <Counter label="second" />}
        </div>
      );
    }

    const harness = createHookHarness();
    let tree = harness.renderTree(Pair, { showSecond: true });
    expect(tree.elements.filter(el => el.type === 'button').map(el => el.text)).toEqual(['first:0', 'second:0']);

    // Incrementing the first sibling leaves the second sibling untouched.
    tree.find(el => el.props['data-label'] === 'first').props.onClick();
    tree = harness.renderTree(Pair, { showSecond: true });
    expect(tree.elements.filter(el => el.type === 'button').map(el => el.text)).toEqual(['first:1', 'second:0']);

    // Unmounting only the second sibling runs only its cleanup and preserves the first sibling's state.
    tree = harness.renderTree(Pair, { showSecond: false });
    expect(cleanups).toEqual(['second']);
    expect(tree.elements.filter(el => el.type === 'button').map(el => el.text)).toEqual(['first:1']);

    harness.unmount();
    expect(cleanups).toEqual(['second', 'first']);
  });

  test('keyed sibling instances preserve their own state across reordering and remount on key change', () => {
    const mounted: string[] = [];
    const unmounted: string[] = [];

    function Item({ id }: { id: string }) {
      const [ticks, setTicks] = React.useState(0);
      React.useEffect(() => {
        mounted.push(id);
        return () => {
          unmounted.push(id);
        };
      }, [id]);
      return (
        <button type="button" data-id={id} onClick={() => setTicks(n => n + 1)}>
          {`${id}:${ticks}`}
        </button>
      );
    }

    function List({ ids }: { ids: string[] }) {
      return (
        <div>
          {ids.map(id => (
            <Item key={id} id={id} />
          ))}
        </div>
      );
    }

    const harness = createHookHarness();
    let tree = harness.renderTree(List, { ids: ['a', 'b'] });
    tree.find(el => el.props['data-id'] === 'a').props.onClick();
    tree = harness.renderTree(List, { ids: ['b', 'a'] });
    expect(tree.elements.filter(el => el.type === 'button').map(el => el.text)).toEqual(['b:0', 'a:1']);
    expect(unmounted).toEqual([]);

    // Replacing key 'b' with 'c' unmounts 'b' and mounts 'c' with fresh state.
    tree = harness.renderTree(List, { ids: ['c', 'a'] });
    expect(tree.elements.filter(el => el.type === 'button').map(el => el.text)).toEqual(['c:0', 'a:1']);
    expect(unmounted).toEqual(['b']);
    expect(mounted).toEqual(['a', 'b', 'c']);

    harness.unmount();
  });
});

describe('hookTestHarness hostProps', () => {
  test('skips React.Fragment and records only host elements', () => {
    function Inner() {
      return (
        <React.Fragment key="wrap">
          <span data-host="alpha">Alpha</span>
        </React.Fragment>
      );
    }

    const tree = (
      <>
        <Inner />
        <button type="button" data-host="beta">
          Beta
        </button>
      </>
    );

    const hosts = hostProps(tree);
    expect(hosts.map(p => p['data-host'])).toEqual(['alpha', 'beta']);
    expect(firstProps(tree, p => p['data-host'] === 'beta')['data-host']).toBe('beta');
  });
});
